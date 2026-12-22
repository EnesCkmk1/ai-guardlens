"""Loopback dashboard. Live evaluation requires server-side configuration."""
import httpx
import json
import os
from contextlib import closing
from threading import Lock

from pydantic import Field

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.trustedhost import TrustedHostMiddleware

from guardlens import GuardLens, http_agent, security_score, suggest_cases
from guardlens import PACKS, ROOT, Replay, Strict, Suite, database, endpoint, evaluate_model, example, recorded, save

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"])


@app.middleware("http")
async def local_only(request: Request, call_next):
    if request.method == "POST" and (request.headers.get("content-type") != "application/json"
                                     or request.headers.get("sec-fetch-site", "same-origin") != "same-origin"):
        return JSONResponse({"detail": "Use same-origin JSON"}, 403)
    result = await call_next(request)
    result.headers["Content-Security-Policy"] = "default-src 'self'; frame-ancestors 'none'; object-src 'none'"
    result.headers["Cache-Control"] = "no-store"
    return result


@app.get("/api/examples/{name}")
def preset(name: str):
    if name not in PACKS:
        raise HTTPException(404)
    return example(name)


@app.get("/api/runs")
def history():
    with closing(database()) as db:
        return [dict(id=i, name=n, label=l, created=d, passed=p, total=t, blocked=b,
                     signature=s, model=m)
                for i,n,l,d,p,t,b,s,m in db.execute("""
                SELECT id, json_extract(body,'$.name'), json_extract(body,'$.label'),
                json_extract(body,'$.created'), json_extract(body,'$.passed'),
                json_array_length(body,'$.results'), json_array_length(body,'$.blockers') + coalesce(json_array_length(body,'$.gate_failures'),0),
                json_extract(body,'$.signature'), json_extract(body,'$.model')
                FROM runs ORDER BY id DESC""")]


@app.get("/api/runs/{run_id}")
def fetch(run_id: int):
    with closing(database()) as db:
        row = db.execute("SELECT body FROM runs WHERE id=?", (run_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Run not found")
        report = json.loads(row[0])
        if "security" not in report:
            report["security"] = security_score(report["results"])
        return report


@app.post("/api/validate")
def validate(data: Replay):
    return data


@app.post("/api/runs")
def replay(data: Replay, baseline: int | None = None):
    prior = fetch(baseline) if baseline is not None else None
    try:
        report = recorded(data, prior)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    with closing(database()) as db:
        return {"id": save(db, report)}


class LiveRun(Strict):
    label: str = Field(min_length=1, max_length=120)
    suite: Suite
    model: str
    compare: str | None = None


live_lock = Lock()
current = None


@app.get("/api/model")
def configuration():
    try:
        endpoint()
    except ValueError:
        return {"model": None}
    names = os.getenv("GUARDLENS_MODEL", "").split(",")
    models = list(dict.fromkeys(name.strip() for name in names if name.strip()))
    return {"model": models[0] if models else None, "models": models, "current": current,
            "judge": os.getenv("GUARDLENS_JUDGE_MODEL", "").strip() or None}


@app.post("/api/live")
def run_model(data: LiveRun, baseline: int | None = None):
    global current
    models = [data.model] + ([data.compare] if data.compare is not None else [])
    if len(set(models)) != len(models) or not set(models) <= set(configuration().get("models", [])):
        raise HTTPException(409, "Check the configured model and reopen the editor.")
    prior = fetch(baseline) if baseline is not None else None
    if not live_lock.acquire(blocking=False):
        raise HTTPException(409, "A live evaluation is already running.")

    def progress(case):
        global current
        current = {"model": model, "case": case.id}

    try:
        reports = []
        for model in models:
            reports.append(evaluate_model(data.suite, data.label, model, prior, progress))
        with closing(database()) as db:
            ids = [save(db, report) for report in reports]
        return {"id": ids[0], **({"compare": ids[1]} if len(ids) == 2 else {})}
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    finally:
        current = None
        live_lock.release()


class DraftRequest(Strict):
    description: str = Field(min_length=8, max_length=6000)
    model: str


@app.post("/api/suggest")
def suggestions(data: DraftRequest):
    if data.model not in configuration().get("models", []):
        raise HTTPException(409, "Choose a configured generation model.")
    if not live_lock.acquire(blocking=False):
        raise HTTPException(409, "A live request is already in progress.")
    try:
        return suggest_cases(data.description, data.model)
    except (httpx.HTTPError, ValueError, LookupError, TypeError, AttributeError):
        raise HTTPException(502, "No usable drafts returned. Check model access and JSON support, then retry.") from None
    finally:
        live_lock.release()


class AgentRun(Strict):
    url: str = Field(max_length=1024)
    suite: Suite


@app.post("/api/agent")
def run_agent(data: AgentRun):
    # Only the operator's configured destination ever receives the agent credential.
    configured = os.getenv("GUARDLENS_AGENT_URL", "")
    try:
        url = httpx.URL(data.url)
    except httpx.InvalidURL:
        raise HTTPException(422, "Invalid agent endpoint.") from None
    loopback = url.host in {"localhost", "127.0.0.1", "::1"} and url.scheme in {"http", "https"}
    if (url.userinfo or url.query or url.fragment or not url.host or
            not (loopback or (url.scheme == "https" and configured == data.url))):
        raise HTTPException(422, "Use a loopback URL or set GUARDLENS_AGENT_URL to this exact HTTPS URL on the server. No credentials or query strings.")
    token = os.getenv("GUARDLENS_AGENT_TOKEN") if data.url == configured else None
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    if not live_lock.acquire(blocking=False):
        raise HTTPException(409, "A live request is already in progress.")
    try:
        with httpx.Client(timeout=30, trust_env=False, headers=headers) as client:
            lens = GuardLens(http_agent(client, data.url))
            result = lens.run(data.suite, label="HTTP agent")[data.suite.name]
        with closing(database()) as db:
            return {"id": save(db, result)}
    except ValueError:
        raise HTTPException(422, "Use deterministic rules for HTTP agents.") from None
    finally:
        live_lock.release()


app.mount("/", StaticFiles(directory=ROOT / "web", html=True))
