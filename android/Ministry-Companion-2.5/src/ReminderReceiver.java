package org.fieldservicecompanion.offlinetest;

import android.app.*;
import android.content.*;
import android.os.Build;
import org.json.*;
import java.util.*;

public final class ReminderReceiver extends BroadcastReceiver {
    static final long HOUR=3600000L;
    private static final String CHANNEL="offline_reminders", ALARM="org.fieldservicecompanion.offlinetest.ALARM", TEST="org.fieldservicecompanion.offlinetest.TEST";
    private static SharedPreferences prefs(Context c){return c.getSharedPreferences("offline_reminders",0);}
    private static AlarmManager alarms(Context c){return c.getSystemService(AlarmManager.class);}
    private static NotificationManager notifications(Context c){return c.getSystemService(NotificationManager.class);}
    static boolean exactAllowed(Context c){return Build.VERSION.SDK_INT<31 || alarms(c).canScheduleExactAlarms();}
    static boolean notificationsAllowed(Context c){
        NotificationManager n=notifications(c);
        if(Build.VERSION.SDK_INT>=24&&!n.areNotificationsEnabled())return false;
        if(Build.VERSION.SDK_INT>=33&&c.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)!=android.content.pm.PackageManager.PERMISSION_GRANTED)return false;
        if(Build.VERSION.SDK_INT>=26){
            NotificationChannel ch=n.getNotificationChannel(CHANNEL);
            if(ch!=null&&ch.getImportance()==NotificationManager.IMPORTANCE_NONE)return false;
        }
        return true;
    }
    private static PendingIntent pending(Context c,String action){
        return PendingIntent.getBroadcast(c,action.equals(TEST)?2:1,new Intent(c,ReminderReceiver.class).setAction(action),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    }
    private static void set(Context c,long at,String action){
        AlarmManager m=alarms(c); PendingIntent pi=pending(c,action);
        if(exactAllowed(c)){
            try{m.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,at,pi);return;}
            catch(SecurityException ignored){} // Permission may change between check and use.
        }
        m.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,at,pi);
    }
    static synchronized boolean saveEvents(Context c,String input){
        try{
            if(input==null||input.length()>1_000_000)return false;
            JSONArray incoming=new JSONArray(input), clean=new JSONArray();
            if(incoming.length()>5000)return false;
            for(int i=0;i<incoming.length();i++){
                JSONObject e=incoming.getJSONObject(i);
                String id=e.getString("id"), kind=e.getString("kind"); long at=e.getLong("at");
                if(id.length()<1||id.length()>180||!("study".equals(kind)||"visit".equals(kind))||at<=0)continue;
                clean.put(new JSONObject().put("id",id).put("kind",kind).put("at",at));
            }
            SharedPreferences p=prefs(c);
            Set<String> sent=new HashSet<>(p.getStringSet("sent",Collections.emptySet()));
            Set<String> active=new HashSet<>();
            for(int i=0;i<clean.length();i++){JSONObject e=clean.getJSONObject(i);if(e.getLong("at")>System.currentTimeMillis())active.add(key(e));}
            sent.retainAll(active);
            if(!p.edit().putString("events",clean.toString()).putStringSet("sent",sent).commit())return false;
            schedule(c);return true;
        }catch(JSONException|RuntimeException ex){return false;}
    }
    private static String key(JSONObject e){return e.optString("kind")+":"+e.optString("id")+":"+e.optLong("at");}
    private static JSONArray events(Context c){
        try{return new JSONArray(prefs(c).getString("events","[]"));}catch(JSONException e){return new JSONArray();}
    }
    static synchronized void schedule(Context c){
        alarms(c).cancel(pending(c,ALARM));
        if(!notificationsAllowed(c))return;
        long now=System.currentTimeMillis(), next=Long.MAX_VALUE;
        Set<String> sent=prefs(c).getStringSet("sent",Collections.emptySet());
        JSONArray rows=events(c);
        for(int i=0;i<rows.length();i++){
            JSONObject e=rows.optJSONObject(i);if(e==null)continue;
            long at=e.optLong("at");
            if(at>now&&!sent.contains(key(e)))next=Math.min(next,at-HOUR);
        }
        if(next!=Long.MAX_VALUE)set(c,Math.max(now+1000,next),ALARM);
    }
    static boolean scheduleTest(Context c){
        if(!notificationsAllowed(c))return false;
        set(c,System.currentTimeMillis()+15000,TEST);return true;
    }
    private static boolean post(Context c,int id,String body){
        if(!notificationsAllowed(c))return false;
        NotificationManager n=notifications(c);
        if(Build.VERSION.SDK_INT>=26) n.createNotificationChannel(new NotificationChannel(CHANNEL,"Study and return visit reminders",NotificationManager.IMPORTANCE_HIGH));
        Intent open=new Intent(c,MainActivity.class).putExtra("reminder",true).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent p=PendingIntent.getActivity(c,id,open,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b=Build.VERSION.SDK_INT>=26?new Notification.Builder(c,CHANNEL):new Notification.Builder(c).setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
        try{
            n.notify(id,b.setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("Ministry Companion Test").setContentText(body)
                .setContentIntent(p).setAutoCancel(true).setVisibility(Notification.VISIBILITY_PRIVATE).build());return true;
        }catch(SecurityException ex){return false;}
    }
    @Override public void onReceive(Context c,Intent i){
        String action=i.getAction();
        if(TEST.equals(action)){post(c,28,"This reminder was scheduled on your phone. No internet needed.");return;}
        if(!ALARM.equals(action)){schedule(c);return;}
        if(!notificationsAllowed(c))return;
        long now=System.currentTimeMillis();
        SharedPreferences p=prefs(c);
        Set<String> sent=new HashSet<>(p.getStringSet("sent",Collections.emptySet())), due=new HashSet<>();
        int studies=0, visits=0;
        JSONArray rows=events(c);
        for(int j=0;j<rows.length();j++){
            JSONObject e=rows.optJSONObject(j);if(e==null)continue;
            long at=e.optLong("at"); String k=key(e);
            if(at>now&&at-HOUR<=now&&!sent.contains(k)&&due.add(k)){if("study".equals(e.optString("kind")))studies++;else visits++;}
        }
        if(!due.isEmpty()){
            String body=studies>0&&visits>0?"Bible studies and return visits are coming up.":
                studies==1?"A Bible study is coming up.":studies>1?"Bible studies are coming up.":
                visits==1?"A return visit is coming up.":"Return visits are coming up.";
            if(post(c,27,body)){sent.addAll(due);p.edit().putStringSet("sent",sent).commit();}
        }
        schedule(c);
    }
}
