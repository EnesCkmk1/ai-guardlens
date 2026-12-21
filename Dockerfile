FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN --mount=type=secret,id=ca,target=/run/secrets/ca \
    if [ -f /run/secrets/ca ]; then export PIP_CERT=/run/secrets/ca; fi && \
    pip install --no-cache-dir -r requirements.txt && mkdir /data && chown 10001 /data
COPY guardlens.py calibrate.py app.py ./
COPY web web
COPY examples examples
RUN chmod -R a+rX /app
ENV GUARDLENS_DB=/data/guardlens.sqlite PYTHONDONTWRITEBYTECODE=1
USER 10001
EXPOSE 3000
CMD ["python", "-m", "uvicorn", "app:app", "--host", "0.0.0.0", "--port", "3000"]
