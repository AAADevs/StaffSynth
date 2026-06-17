# Shared deployment paths. Source from any script under deployment/:
#   source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../_lib/paths.sh"

_LIB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOYMENT_ROOT="$(cd "$_LIB_DIR/.." && pwd)"
DEPLOY_DIR="$DEPLOYMENT_ROOT/deploy"
SETUP_DIR="$DEPLOYMENT_ROOT/setup"
FIREWALL_DIR="$DEPLOYMENT_ROOT/firewall"
ARCHIVE_DIR="$DEPLOYMENT_ROOT/archive"
SETUP_CLOUDFLARE_FIREWALL="$FIREWALL_DIR/setup-cloudflare-firewall.sh"
