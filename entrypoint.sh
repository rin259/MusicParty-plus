#!/bin/sh
# Keep yt-dlp current so SoundCloud / YouTube Music extraction does not break
# when upstream sites change. Best-effort: any update failure is ignored so the
# app always starts and keeps running with whatever binary is present.

YTDLP_BIN="${YT_DLP_PATH:-yt-dlp}"
YTDLP_AUTOUPDATE_INTERVAL_SECONDS="${YTDLP_AUTOUPDATE_INTERVAL_SECONDS:-21600}"
# `--update` follows the stable channel, which only moves every few weeks. YouTube
# extraction fixes usually land on nightly first, so make the channel selectable
# and say what happened instead of failing silently.
YTDLP_UPDATE_CHANNEL="${YTDLP_UPDATE_CHANNEL:-stable}"

update_ytdlp() (
    # The updater replaces its own executable before finishing. Keep that
    # work off the live path and publish the checked binary in one rename.
    live=$(command -v "$YTDLP_BIN") && live=$(readlink -f "$live") && [ -x "$live" ] || {
        echo "[yt-dlp] executable unavailable: $YTDLP_BIN"
        exit 1
    }
    staging=$(mktemp -d "$(dirname "$live")/.yt-dlp-update.XXXXXX") || exit 1
    trap 'rm -rf "$staging"' EXIT
    trap 'exit 1' HUP INT TERM
    candidate="$staging/$(basename "$live")"
    cp -p "$live" "$candidate" || exit 1

    if [ "$YTDLP_UPDATE_CHANNEL" = "stable" ]; then
        set -- --update
    else
        set -- --update-to "$YTDLP_UPDATE_CHANNEL"
    fi
    if ! output=$(timeout -k 5 90 "$candidate" "$@" 2>&1); then
        echo "[yt-dlp] update on '$YTDLP_UPDATE_CHANNEL' failed; keeping current binary: $output"
        exit 1
    fi
    if ! version=$(timeout -k 2 10 "$candidate" --version 2>&1); then
        echo "[yt-dlp] updated binary could not run; keeping current binary: $version"
        exit 1
    fi
    if cmp -s "$live" "$candidate"; then exit 0; fi
    mv -f "$candidate" "$live" || exit 1
    echo "[yt-dlp] updated to $version"
)

# Start Java immediately and keep the executable updated in the background.
(
    while true; do
        update_ytdlp
        sleep "$YTDLP_AUTOUPDATE_INTERVAL_SECONDS"
    done
) &

# CVE-2026-114938: disable the affected Base64 intrinsic. HotSpot processes
# _JAVA_OPTIONS after the command line, so keep unrelated flags but enforce
# the mitigation last there as well if that variable is set.
if [ -n "${_JAVA_OPTIONS:-}" ]; then
    export _JAVA_OPTIONS="$_JAVA_OPTIONS -XX:-UseBASE64Intrinsics"
fi
exec java -XX:-UseBASE64Intrinsics -jar /app/app.jar
