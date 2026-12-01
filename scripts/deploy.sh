#!/usr/bin/env bash
# Deploy simples com rollback automático (roda no servidor, na pasta do docker-compose.yml).
#
#   Uso: bash scripts/deploy.sh <versao>        ex.: bash scripts/deploy.sh 0.1.0
#
# Passos:
#   1. grava a nova versão em APP_VERSION no .env;
#   2. baixa a imagem dessa versão e recria api e worker;
#   3. espera os health checks dos containers e confere o readiness pela porta do Nginx;
#   4. se qualquer passo falhar, regrava a versão anterior e sobe de novo (rollback).
#
# Estratégia e limites: docs/entrega-continua/estrategia-de-deploy.md
set -euo pipefail

NOVA="${1:?Informe a versão a publicar, ex.: 0.1.0}"
ARQUIVO_ENV=".env"
ESPERA_SEGUNDOS=120

[ -f "$ARQUIVO_ENV" ] || { echo "Arquivo $ARQUIVO_ENV não encontrado em $(pwd)." >&2; exit 1; }

ler_env() { grep -E "^$1=" "$ARQUIVO_ENV" | tail -n 1 | cut -d= -f2- || true; }

definir_versao() {
  if grep -qE '^APP_VERSION=' "$ARQUIVO_ENV"; then
    sed -i.anterior -E "s|^APP_VERSION=.*|APP_VERSION=$1|" "$ARQUIVO_ENV"
  else
    echo "APP_VERSION=$1" >> "$ARQUIVO_ENV"
  fi
}

subir() {
  docker compose pull api worker &&
    docker compose up -d --no-build --wait --wait-timeout "$ESPERA_SEGUNDOS" api worker &&
    # O Nginx resolve o endereço da API quando carrega a configuração: recarrega para pegar o container novo.
    docker compose exec -T nginx nginx -s reload
}

verificar() {
  local porta
  porta="$(ler_env HTTP_PORT)"
  for _ in 1 2 3 4 5; do
    if curl -fsS --max-time 5 "http://127.0.0.1:${porta:-8080}/api/v1/health/ready" > /dev/null; then
      return 0
    fi
    sleep 3
  done
  return 1
}

ANTERIOR="$(ler_env APP_VERSION)"
echo "Versão atual: ${ANTERIOR:-nenhuma}. Versão nova: $NOVA."

definir_versao "$NOVA"
if subir && verificar; then
  echo "Deploy da versão $NOVA concluído."
  exit 0
fi

echo "Deploy da versão $NOVA falhou." >&2
if [ -z "$ANTERIOR" ] || [ "$ANTERIOR" = "$NOVA" ]; then
  echo "Não há versão anterior para voltar. Siga o runbook de incidentes." >&2
  exit 1
fi

echo "Rollback: voltando para a versão $ANTERIOR." >&2
definir_versao "$ANTERIOR"
if subir && verificar; then
  echo "Rollback para a versão $ANTERIOR concluído. A versão $NOVA não está no ar." >&2
else
  echo "Rollback para a versão $ANTERIOR também falhou. Siga o runbook de incidentes." >&2
fi
exit 1
