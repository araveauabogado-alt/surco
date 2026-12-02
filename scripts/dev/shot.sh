#!/bin/bash
# uso: shot.sh salida.png "js1|||js2..."
cd "$(dirname "$0")/../.."
CLICK='var clk=(t)=>{const b=[...document.querySelectorAll("button")].find(x=>x.textContent.trim().startsWith(t)); if(!b) throw new Error("no "+t); b.click();};'
STEPS=$(echo "$2" | sed "s/@@/$CLICK/g")
SURCO_DATA_DIR=/tmp/demo/data SURCO_SNAPSHOT_WINDOW=$3 SURCO_SNAPSHOT=$1 SURCO_SNAPSHOT_STEPS="$STEPS" timeout 90 xvfb-run -a -s "-screen 0 1440x900x24" ./node_modules/electron/dist/electron . --no-sandbox --disable-gpu 2>&1 | grep -iv "dbus\|fontconfig\|viz\|gpu\|openssl" | tail -5
