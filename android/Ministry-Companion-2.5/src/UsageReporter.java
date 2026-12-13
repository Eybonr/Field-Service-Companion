package org.fieldservicecompanion.offlinetest;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.SystemClock;
import javax.net.ssl.HttpsURLConnection;
import java.net.URL;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Counts only opted-in active installations. Does not touch reminder keys or records. */
final class UsageReporter {
    private static final long DAY_MS = 86400000L;
    private static final long MIN_RETRY_MS = 60000L;
    private static final ExecutorService executor = Executors.newSingleThreadExecutor();
    private static final Object LOCK = new Object();
    private static final SecureRandom random = new SecureRandom();
    private static boolean busy;
    private static long retryAfter;
    private static long stateRevision;
    private final SharedPreferences prefs;
    private final String endpoint;
    private final String origin;

    UsageReporter(Context context, String endpoint, String origin) {
        this.prefs = context.getSharedPreferences("optional_usage_25", Context.MODE_PRIVATE);
        this.endpoint = endpoint;
        this.origin = origin;
    }

    String status() { return prefs.getString("mode", "off"); }
    boolean isSharing() { return "on".equals(status()); }

    void enable() {
        synchronized(LOCK) {
            String id = prefs.getString("id", "");
            if (!id.matches("[0-9a-f]{32}")) {
                byte[] bytes = new byte[16];
                random.nextBytes(bytes);
                StringBuilder s = new StringBuilder(32);
                for (byte b : bytes) {
                    s.append(Character.forDigit((b & 255) >>> 4, 16));
                    s.append(Character.forDigit(b & 15, 16));
                }
                id = s.toString();
            }
            prefs.edit().putString("mode","on").putString("id",id).remove("day").apply();
            stateRevision++;
            retryAfter=0;
        }
        sync();
    }

    void disable() {
        synchronized(LOCK) {
            if (!isSharing()) return;
            prefs.edit().putString("mode","forget").remove("day").apply();
            stateRevision++;
            retryAfter=0;
        }
        sync();
    }

    void sync() {
        synchronized(LOCK) {
            final String mode=status(), id=prefs.getString("id","");
            final long day=System.currentTimeMillis()/DAY_MS, revision=stateRevision;
            if (busy || SystemClock.elapsedRealtime()<retryAfter ||
                !id.matches("[0-9a-f]{32}") || (!"on".equals(mode) && !"forget".equals(mode)) ||
                ("on".equals(mode) && prefs.getLong("day",-1)==day)) return;
            busy=true;
            executor.execute(()->{
                boolean success=false;
                synchronized(LOCK) {
                    if(revision!=stateRevision){busy=false;sync();return;}
                }
                try { success=send(id,mode); } catch(Exception ignored) { /* Always best-effort. */ }
                synchronized(LOCK) {
                    busy=false;
                    if(revision!=stateRevision) { retryAfter=0;sync();return; }
                    if(!success){ retryAfter=SystemClock.elapsedRealtime()+MIN_RETRY_MS;return; }
                    if("forget".equals(mode)) prefs.edit().clear().apply();
                    else prefs.edit().putLong("day",day).apply();
                }
            });
        }
    }

    private boolean send(String id,String mode) throws Exception {
        String action = "forget".equals(mode) ? "forget" : "active";
        byte[] body = ("{\"id\":\""+id+"\",\"action\":\""+action+"\"}").getBytes(StandardCharsets.UTF_8);
        HttpsURLConnection conn=(HttpsURLConnection)new URL(endpoint).openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setConnectTimeout(4500);
        conn.setReadTimeout(4500);
        conn.setUseCaches(false);
        conn.setRequestMethod("POST");
        conn.setRequestProperty("Content-Type","application/json");
        conn.setRequestProperty("Origin",origin);
        conn.setRequestProperty("User-Agent","Ministry-Companion-Android");
        conn.setDoOutput(true);
        conn.setFixedLengthStreamingMode(body.length);
        try {
            try(OutputStream out=conn.getOutputStream()){out.write(body);}
            return conn.getResponseCode()==204;
        } finally { conn.disconnect(); }
    }
}
