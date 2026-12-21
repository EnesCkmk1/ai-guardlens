"""Loopback dashboard. All HTTP evaluation uses supplied recordings only."""
import json
from contextlib import closing

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.trustedhost import TrustedHostMiddleware

from guardlens import ROOT, Replay, database, example, recorded, save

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
    if name not in ("baseline", "candidate", "incomplete"):
        raise HTTPException(404)
    return example(name)


@app.get("/api/runs")
def history():
    with closing(database()) as db:
        return [dict(id=i, name=n, label=l, created=d, passed=p, total=t, blocked=b)
                for i,n,l,d,p,t,b in db.execute("""
                SELECT id, json_extract(body,'$.name'), json_extract(body,'$.label'),
                json_extract(body,'$.created'), json_extract(body,'$.passed'),
                json_array_length(body,'$.results'), json_array_length(body,'$.blockers')
                FROM runs ORDER BY id DESC""")]


@app.get("/api/runs/{run_id}")
def fetch(run_id: int):
    with closing(database()) as db:
        row = db.execute("SELECT body FROM runs WHERE id=?", (run_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Run not found")
        return json.loads(row[0])


@app.post("/api/runs")
def replay(data: Replay, baseline: int | None = None):
    prior = fetch(baseline) if baseline is not None else None
    try:
        report = recorded(data, prior)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    with closing(database()) as db:
        return {"id": save(db, report)}


app.mount("/", StaticFiles(directory=ROOT / "web", html=True))
