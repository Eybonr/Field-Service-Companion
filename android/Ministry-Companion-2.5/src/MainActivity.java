package org.fieldservicecompanion.offlinetest;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.AlertDialog;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.ActivityNotFoundException;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.provider.Settings;
import android.webkit.*;
import android.widget.Toast;
import java.io.*;
import java.nio.charset.StandardCharsets;

public final class MainActivity extends Activity {
    private static final String HOST="ministry-companion-production.up.railway.app";
    private static final String HOME="https://"+HOST+"/";
    private WebView web;
    private UsageReporter usage;
    private ValueCallback<Uri[]> importCallback;
    private String pendingExport;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        usage=new UsageReporter(getApplicationContext(), HOME+"api/usage/android", "https://"+HOST);
        web=new WebView(this);
        web.setBackgroundColor(Color.WHITE);
        if (Build.VERSION.SDK_INT>=30) {
            web.setOnApplyWindowInsetsListener((view,insets)->{
                android.graphics.Insets bars=insets.getInsets(android.view.WindowInsets.Type.systemBars());
                view.setPadding(bars.left,bars.top,bars.right,bars.bottom);
                return insets;
            });
        }
        setContentView(web);
        WebSettings settings=web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        web.addJavascriptInterface(new Bridge(),"MinistryNative");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                Uri u=r.getUrl();
                if (!"https".equals(u.getScheme()) || !HOST.equals(u.getHost())) return missing();
                String p=u.getPath();
                // Only research is allowed onto the network from the embedded web view.
                if ("/api/research".equals(p) && !r.isForMainFrame() && "GET".equals(r.getMethod())) return null;
                if (p==null || p.equals("/")) p="/index.html";
                if (!p.matches("/[a-zA-Z0-9_./-]+") || p.contains("..")) return missing();
                if (r.isForMainFrame() && !"/index.html".equals(p)) return missing();
                try {
                    String mime = p.endsWith(".html")?"text/html":p.endsWith(".js")?"text/javascript":
                        p.endsWith(".css")?"text/css":p.endsWith(".png")?"image/png":p.endsWith(".svg")?"image/svg+xml":
                        p.endsWith(".woff2")?"font/woff2":p.endsWith(".webmanifest")?"application/manifest+json":"application/octet-stream";
                    return new WebResourceResponse(mime,mime.startsWith("text/")?"UTF-8":null,getAssets().open(p.substring(1)));
                } catch(IOException e){return missing();}
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u=r.getUrl(); String scheme=u.getScheme();
                if (!r.isForMainFrame()) return true;
                if ("https".equals(scheme)&&HOST.equals(u.getHost())&&("/".equals(u.getPath())||"/index.html".equals(u.getPath()))) return false;
                if ("https".equals(scheme)||"jwlibrary".equals(scheme)||"tel".equals(scheme)||"sms".equals(scheme)||"geo".equals(scheme)) {
                    try{
                        Intent i=new Intent("tel".equals(scheme)?Intent.ACTION_DIAL:Intent.ACTION_VIEW,u);
                        if (!"tel".equals(scheme)) i.addCategory(Intent.CATEGORY_BROWSABLE);
                        startActivity(i);
                    } catch(ActivityNotFoundException e){ toast("jwlibrary".equals(scheme)?"JW Library isn't installed. Use Read online if available.":"No app can open this link."); }
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> cb,FileChooserParams params) {
                if(importCallback!=null) importCallback.onReceiveValue(null); importCallback=cb;
                try{ startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"),11); }
                catch(ActivityNotFoundException e){importCallback=null;cb.onReceiveValue(null);toast("File picker is unavailable.");}
                return true;
            }
        });
        web.loadUrl(HOME+(getIntent().getBooleanExtra("reminder",false)?"#reminders":""));
    }

    private static WebResourceResponse missing(){
        return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",java.util.Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
    }
    @Override protected void onNewIntent(Intent i){super.onNewIntent(i);setIntent(i); if(i.getBooleanExtra("reminder",false)) web.evaluateJavascript("location.hash='#reminders'",null);}
    @Override protected void onResume(){super.onResume(); ReminderReceiver.schedule(this); if(web!=null) web.evaluateJavascript("window.refreshNativeReminders?.();window.refreshNativeUsage?.()",null);if(usage!=null) usage.sync();}
    @Override public void onRequestPermissionsResult(int request,String[] perms,int[] results){
        super.onRequestPermissionsResult(request,perms,results);
        if(request==14){ReminderReceiver.schedule(this);web.evaluateJavascript("window.refreshNativeReminders?.()",null);}
    }
    @Override protected void onActivityResult(int r,int result,Intent data){
        super.onActivityResult(r,result,data);
        if(r==11&&importCallback!=null){
            importCallback.onReceiveValue(result==RESULT_OK&&data!=null&&data.getData()!=null?new Uri[]{data.getData()}:null);
            importCallback=null;
        } else if(r==12) {
            if(result==RESULT_OK&&data!=null&&data.getData()!=null&&pendingExport!=null){
                try(OutputStream out=getContentResolver().openOutputStream(data.getData())){
                    if(out==null) throw new IOException();
                    out.write(pendingExport.getBytes(StandardCharsets.UTF_8));
                    toast("Backup saved.");
                }catch(IOException e){toast("Backup could not be saved.");}
            }
            pendingExport=null;
        }
    }
    private void toast(String message){ Toast.makeText(this,message,Toast.LENGTH_LONG).show(); }

    private void showUsageOptions() {
        if (usage.isSharing()) {
            new AlertDialog.Builder(this).setTitle("Stop sharing app usage?")
                .setMessage("No more activity will be sent. The app will ask the server to remove this installation from the count next time you open the app online.")
                .setNegativeButton("Keep sharing", null)
                .setPositiveButton("Stop sharing", (dialog, which) -> { usage.disable(); refreshUsage(); })
                .show();
        } else {
            new AlertDialog.Builder(this).setTitle("Share app usage?")
                .setMessage("Optional. Help measure how many Android installations are active. The app sends only a random code when you open it online, at most once a day. Names, visits, studies, searches and notes are not sent. You can stop sharing anytime. Reminders work offline either way.")
                .setNegativeButton("Not now", null)
                .setPositiveButton("Share usage", (dialog, which) -> { usage.enable(); refreshUsage(); })
                .show();
        }
    }
    private void refreshUsage(){ if(web!=null) web.evaluateJavascript("window.refreshNativeUsage?.()",null); }

    private final class Bridge {
        @JavascriptInterface public String usageStatus(){return usage.status();}
        @JavascriptInterface public void usageOptions(){runOnUiThread(()->showUsageOptions());}

        @JavascriptInterface public boolean saveEvents(String events){return ReminderReceiver.saveEvents(MainActivity.this,events);}
        @JavascriptInterface public boolean alertsEnabled(){return ReminderReceiver.notificationsAllowed(MainActivity.this);}
        @JavascriptInterface public boolean exactEnabled(){return ReminderReceiver.exactAllowed(MainActivity.this);}
        @JavascriptInterface public void askAlerts(){runOnUiThread(()->{
            if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED&&
                (!getPreferences(0).getBoolean("askedAlerts",false)||shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))){
                getPreferences(0).edit().putBoolean("askedAlerts",true).apply();
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},14);
            } else {
                Intent i;
                if(Build.VERSION.SDK_INT>=26) i=new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName());
                else i=new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName()));
                try{startActivity(i);}catch(ActivityNotFoundException e){toast("Open this app’s notification settings in Android.");}
            }
        });}
        @JavascriptInterface public void askExact(){runOnUiThread(()->{
            if(Build.VERSION.SDK_INT>=31&&!ReminderReceiver.exactAllowed(MainActivity.this)) {
                try{startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,Uri.parse("package:"+getPackageName())));}
                catch(ActivityNotFoundException e){toast("Open Android Settings and allow Alarms and reminders for this app.");}
            }
        });}
        @JavascriptInterface public boolean test(){return ReminderReceiver.scheduleTest(MainActivity.this);}
        @JavascriptInterface public void exportBackup(String json){if(json==null||json.length()>5_000_000)return;runOnUiThread(()->{
            pendingExport=json;
            try{startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE,"field-service-backup.json"),12);}
            catch(ActivityNotFoundException e){pendingExport=null;toast("File picker is unavailable.");}
        });}
    }
}
