#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_JAR:?}" "${ANDROID_BUILD_TOOLS:?}" "${ECJ_JAR:?}" "${APK_KEYSTORE:?}" "${APK_KEY_ALIAS:?}" "${APK_KEY_PASS_FILE:?}"
BT="$ANDROID_BUILD_TOOLS"; mkdir -p out/classes out/dex
"$BT/aapt2" compile --dir res -o out/resources.zip
"$BT/aapt2" link --manifest AndroidManifest.xml -I "$ANDROID_JAR" -A assets -o out/base.apk out/resources.zip
java -jar "$ECJ_JAR" -source 8 -target 8 -nowarn -proc:none -classpath "$ANDROID_JAR" -d out/classes src/*.java
mapfile -d '' classes < <(find out/classes -name '*.class' -print0)
"$BT/d8" --lib "$ANDROID_JAR" --min-api 23 --output out/dex "${classes[@]}"
cp out/base.apk out/with-dex.apk
python3 - <<'PY'
from zipfile import ZipFile
with ZipFile('out/with-dex.apk','a') as z: z.write('out/dex/classes.dex','classes.dex')
PY
"$BT/zipalign" -p -f 4 out/with-dex.apk out/aligned.apk
OUT=out/Ministry-Companion-2.4-Offline-Reminder-Test.apk
"$BT/apksigner" sign --ks "$APK_KEYSTORE" --ks-pass "file:$APK_KEY_PASS_FILE" --ks-key-alias "$APK_KEY_ALIAS" --out "$OUT" out/aligned.apk
"$BT/apksigner" verify "$OUT"
"$BT/zipalign" -c -p 4 "$OUT"
