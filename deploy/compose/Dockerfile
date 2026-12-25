# Immagine di Jarvis (Node + micro-servizio Python della voce). Si costruisce dalla radice del progetto:
#   docker compose -f deploy/compose/docker-compose.yml build
FROM node:22-bookworm-slim

# espeak-ng: voce locale di riserva; python3: micro-servizio della voce neurale gratuita (edge-tts).
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv espeak-ng ca-certificates curl tzdata \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY requirements.txt ./
RUN python3 -m venv .venv && .venv/bin/pip install --no-cache-dir -r requirements.txt
COPY . .

# L'utente «node» (uid 1000) non è root. I dati stanno in /app/data (volume).
ENV NODE_ENV=production PORT=4173 JARVIS_LAN=1 XDG_CONFIG_HOME=/xdg
RUN mkdir -p /app/data /xdg && chown -R node:node /app/data /xdg
USER node
EXPOSE 4173
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS http://127.0.0.1:4173/api/alexa >/dev/null || exit 1
CMD ["node", "server.mjs"]
