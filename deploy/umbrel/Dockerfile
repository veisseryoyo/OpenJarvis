# Keep the upstream base tags and immutable digests.
# The compiled web assets are architecture independent.
FROM --platform=$BUILDPLATFORM node:22.23.0-slim@sha256:d9f850096136edbc402debdd8729579a288aac64574ada0ff4db26b6ae58b0b2 AS frontend
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json frontend/.npmrc ./
RUN npm install --global npm@11.19.0 && npm ci --ignore-scripts
COPY frontend/ ./
RUN VITE_UMBREL_GROQ=1 npm run build

FROM python:3.12.16-slim-bookworm@sha256:935c3c5b12357a7e10caa9c1e6ca5692344d97cf229832ef584be2cec9fc03df
WORKDIR /app
COPY deploy/umbrel/requirements.txt /tmp/requirements.txt
RUN python -m pip install --no-cache-dir --require-hashes -r /tmp/requirements.txt \
    && rm /tmp/requirements.txt \
    && groupadd --gid 10001 jarvis \
    && useradd --uid 10001 --gid 10001 --no-create-home jarvis \
    && install -d -m 0700 -o 10001 -g 10001 /var/lib/openjarvis
COPY src/openjarvis/__init__.py openjarvis/__init__.py
COPY src/openjarvis/server/__init__.py src/openjarvis/server/models.py src/openjarvis/server/umbrel_groq.py src/openjarvis/server/umbrel_memory.py src/openjarvis/server/umbrel_home.py src/openjarvis/server/umbrel_provider.py src/openjarvis/server/umbrel_chat_memory.py openjarvis/server/
COPY --from=frontend /build/src/openjarvis/server/static/ openjarvis/server/static/
ENV OPENJARVIS_GROQ_DATA=/var/lib/openjarvis PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
USER 10001:10001
EXPOSE 8080
CMD ["python", "-m", "uvicorn", "openjarvis.server.umbrel_groq:create_app", "--factory", "--host", "0.0.0.0", "--port", "8080", "--no-access-log", "--limit-concurrency", "24"]
