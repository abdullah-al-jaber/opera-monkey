#!/system/bin/sh

MODULE_DIRECTORY=${0%/*}

while [ "$(getprop sys.boot_completed)" != "1" ]; do
    sleep 2
done

NODE="$MODULE_DIRECTORY/node_bins/node"
PROJECT="$MODULE_DIRECTORY/sources"
ESBUILD="$PROJECT/node_modules/@esbuild/android-arm64/bin/esbuild"

export PATH="$MODULE_DIRECTORY/node_bins:$PATH"
export LD_LIBRARY_PATH="$MODULE_DIRECTORY/node_libs"

cd "$PROJECT" || exit 1
chmod 755 "$NODE" "$ESBUILD"
"$NODE" --watch server.ts
