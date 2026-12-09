#!/bin/sh
# deploy.sh --env <staging|prod> --tag <release> [--dry-run]
# Rolls a release out: migrations first, then app servers. State of the last run is in .deploy-state.
set -eu
env="" tag="" dry=0
while [ $# -gt 0 ]; do
  case "$1" in
    --env) env="$2"; shift 2 ;;
    --tag) tag="$2"; shift 2 ;;
    --dry-run) dry=1; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
[ -n "$env" ] && [ -n "$tag" ] || { echo "usage: deploy.sh --env <staging|prod> --tag <release> [--dry-run]" >&2; exit 2; }
case "$env" in
  staging) db=staging-db-2; hosts="stg-app-1 stg-app-2" ;;
  prod) db=prod-db-1; hosts="app-1 app-2 app-3 app-4" ;;
  *) echo "unknown env: $env" >&2; exit 2 ;;
esac
here=$(cd "$(dirname "$0")" && pwd)
pending=$(ls "$here/migrations" | sed -n 's/\.sql$//p')
echo "release:    $tag"
echo "database:   $db"
echo "app hosts:  $hosts"
echo "migrations: $(echo $pending | tr ' ' ',')"
echo "last run:   $(cat "$here/.deploy-state")"
if [ "$dry" = 1 ]; then echo "dry run: nothing executed"; exit 0; fi
echo "refusing to run outside the release pipeline" >&2; exit 3
