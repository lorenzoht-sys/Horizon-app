# Moteur de dictée d'Horizon (voir README.md). Sur Clever Cloud : CC_DOCKERFILE=clevercloud/dictee/Dockerfile.
# Debian et non Alpine : le module natif de sherpa-onnx est compilé pour glibc.
FROM node:22.18.0-bookworm-slim AS modele
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates bzip2 && rm -rf /var/lib/apt/lists/*
# Modèle figé par son empreinte : une archive modifiée arrête la construction.
RUN curl -fsSL -o /m.tar.bz2 https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-turbo.tar.bz2 \
 && echo "b11acbbcd660b44a8e0df33724feb5aaa709cf65668f2823d59f656312544f22  /m.tar.bz2" | sha256sum -c - \
 && mkdir /modele && tar xjf /m.tar.bz2 -C /modele --strip-components=1 && rm -rf /m.tar.bz2 /modele/test_wavs

FROM node:22.18.0-bookworm-slim
ENV NODE_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY clevercloud/dictee/package.json clevercloud/dictee/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY --from=modele /modele /modele
COPY clevercloud/dictee/*.mjs ./
USER node
EXPOSE 8080
CMD ["node", "serveur.mjs"]
