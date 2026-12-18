package dev.orion.sample;

import android.app.Activity;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.SystemClock;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * The proof app: it does nothing but say, on screen and in logcat, that it is running.
 *
 * It exists so "ORION runs Android apps" can be a photograph and a log line instead of a
 * claim. Two things are deliberate:
 *
 *  - a counter that changes every second. A still frame of a static splash screen proves
 *    that something drew pixels; two frames a few seconds apart with different numbers prove
 *    a process is alive and executing the app's own code.
 *  - the same numbers go to logcat under the tag ORIONAPK, so the proof can read the app's
 *    own words out of the runtime instead of trusting a title bar.
 *
 * It asks Android for no permission at all, and it talks to no network: there is nothing
 * here to grant, and nothing here that can reach out.
 */
public class MainActivity extends Activity {

    public static final String TAG = "ORIONAPK";

    private TextView head;
    private TextView body;
    private int ticks = 0;
    private long startedAt = 0;
    private final Handler handler = new Handler();

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            ticks++;
            long up = (SystemClock.elapsedRealtime() - startedAt) / 1000L;
            String clock = new SimpleDateFormat("HH:mm:ss", Locale.US).format(new Date());
            head.setText("ORION is running an Android app");
            body.setText(
                    "package  dev.orion.sample\n"
                            + "build    1\n"
                            + "ticks    " + ticks + "\n"
                            + "uptime   " + up + " s\n"
                            + "clock    " + clock + "\n"
                            + "android  " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")\n"
                            + "device   " + Build.MODEL);
            Log.i(TAG, "tick n=" + ticks + " up=" + up + "s clock=" + clock
                    + " sdk=" + Build.VERSION.SDK_INT + " model=" + Build.MODEL);
            handler.postDelayed(this, 1000L);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        startedAt = SystemClock.elapsedRealtime();
        Log.i(TAG, "started pkg=dev.orion.sample pid=" + android.os.Process.myPid()
                + " sdk=" + Build.VERSION.SDK_INT + " release=" + Build.VERSION.RELEASE);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.rgb(10, 13, 28));
        int pad = (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, 24,
                getResources().getDisplayMetrics());
        root.setPadding(pad, pad, pad, pad);

        head = new TextView(this);
        head.setTextColor(Color.rgb(233, 236, 243));
        head.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        head.setGravity(Gravity.CENTER);

        body = new TextView(this);
        body.setTextColor(Color.rgb(150, 200, 255));
        body.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        body.setPadding(0, pad, 0, 0);
        body.setGravity(Gravity.CENTER);

        root.addView(head);
        root.addView(body);
        setContentView(root);

        handler.post(tick);
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(tick);
        Log.i(TAG, "stopped after " + ticks + " ticks");
        super.onDestroy();
    }
}
