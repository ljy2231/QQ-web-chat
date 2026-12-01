FROM python:3.12-slim AS base
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=/opt/deps
WORKDIR /app
RUN mkdir -p /data && chown 10001:10001 /data

FROM base AS deps-offline
COPY vendor-amd64/ /opt/deps/
RUN python -c "import aiohttp; print(aiohttp.__version__)"

FROM base AS deps-online
COPY requirements.txt /app/
RUN pip install --no-cache-dir --target /opt/deps -r requirements.txt

FROM deps-offline AS local
COPY --chown=10001:10001 gateway.py server.py setup.html ./
COPY --chown=10001:10001 static/ static/
COPY --chown=10001:10001 templates/ templates/
COPY --chown=10001:10001 webchat/ webchat/
USER 10001:10001
EXPOSE 4500
CMD ["python", "gateway.py"]

FROM deps-online AS portable
COPY --chown=10001:10001 gateway.py server.py setup.html ./
COPY --chown=10001:10001 static/ static/
COPY --chown=10001:10001 templates/ templates/
COPY --chown=10001:10001 webchat/ webchat/
USER 10001:10001
EXPOSE 4500
CMD ["python", "gateway.py"]
