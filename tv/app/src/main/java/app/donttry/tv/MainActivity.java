package app.donttry.tv;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Don't Try for Google TV: the Don't Try web app in TV mode, full screen, driven by the remote. The web app is loaded
 * live, so improvements arrive without reinstalling; a new version of this shell is offered from inside the app.
 */
public class MainActivity extends Activity {

    private static final String SITE = BuildConfig.SITE;
    private static final String HOME = SITE + "/?tv=1";
    private static final String VERSION_INFO = SITE + "/tv-app.json";
    private static final String ACTION_INSTALLED = "app.donttry.tv.INSTALLED";

    private FrameLayout root;
    private WebView web;
    private View fullscreenView;
    private WebChromeClient.CustomViewCallback fullscreenCallback;
    private boolean checkedForUpdate;
    private boolean offline;

    /** An update waiting for "Install unknown apps" to be allowed (survives the restart that setting causes). */
    private SharedPreferences pending() {
        return getSharedPreferences("pending-install", MODE_PRIVATE);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#111A22"));
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#111A22"));
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // progress, notes, downloads
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); // a lecture starts when opened with the remote
        s.setUserAgentString(s.getUserAgentString() + " DontTryTV/" + versionCode());

        web.addJavascriptInterface(new Bridge(), "DontTryTV");
        web.setWebChromeClient(new WebChromeClient() {
            // A video's own full-screen button (YouTube's): show it over everything; Back returns.
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (fullscreenView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                fullscreenView = view;
                fullscreenCallback = callback;
                root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                web.setVisibility(View.GONE);
                view.requestFocus();
            }

            @Override
            public void onHideCustomView() {
                leaveFullscreen();
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // Stay inside Don't Try; anything else goes to whichever app on the TV opens it.
                Uri uri = request.getUrl();
                if (Uri.parse(SITE).getHost().equals(uri.getHost())) return false;
                tryStart(new Intent(Intent.ACTION_VIEW, uri));
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showOffline();
            }
        });

        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        web.requestFocus(View.FOCUS_DOWN);
        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(HOME);
        handleInstallResult(getIntent());
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        String waiting = pending().getString("apk", null);
        if (waiting != null && canInstall()) {
            pending().edit().clear().apply();
            File apk = new File(waiting);
            if (apk.exists()) install(apk);
        }
        if (!checkedForUpdate) {
            checkedForUpdate = true;
            checkForUpdate();
        }
    }

    @Override
    protected void onPause() {
        // Leaving the app (Home button): stop the lecture, as the TV's own apps do.
        web.evaluateJavascript("window.__dtMedia && window.__dtMedia('pause')", null);
        setAwake(false);
        super.onPause();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleInstallResult(intent);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int key = event.getKeyCode();
        boolean up = event.getAction() == KeyEvent.ACTION_UP;

        // Back: leave a full-screen video, else let the web app go back; leave the app only from Home.
        if (key == KeyEvent.KEYCODE_BACK) {
            if (up) {
                if (fullscreenView != null) {
                    leaveFullscreen();
                } else if (offline) {
                    finish();
                } else {
                    web.evaluateJavascript("(window.__dtBack && window.__dtBack()) ? 'yes' : 'no'", result -> {
                        if (!"\"yes\"".equals(result)) finish();
                    });
                }
            }
            return true;
        }

        // No connection page: OK tries again.
        if (offline && (key == KeyEvent.KEYCODE_DPAD_CENTER || key == KeyEvent.KEYCODE_ENTER)) {
            if (up) {
                offline = false;
                web.loadUrl(HOME);
            }
            return true;
        }

        // The remote's media keys.
        String media = null;
        switch (key) {
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: media = "toggle"; break;
            case KeyEvent.KEYCODE_MEDIA_PLAY: media = "play"; break;
            case KeyEvent.KEYCODE_MEDIA_PAUSE: media = "pause"; break;
            case KeyEvent.KEYCODE_MEDIA_REWIND: media = "back"; break;
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD: media = "forward"; break;
        }
        if (media != null) {
            if (up) web.evaluateJavascript("window.__dtMedia && window.__dtMedia('" + media + "')", null);
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    private void leaveFullscreen() {
        if (fullscreenView == null) return;
        root.removeView(fullscreenView);
        fullscreenView = null;
        if (fullscreenCallback != null) fullscreenCallback.onCustomViewHidden();
        fullscreenCallback = null;
        web.setVisibility(View.VISIBLE);
        web.requestFocus();
    }

    private void showOffline() {
        offline = true;
        String html = "<html><body style='margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;"
                + "justify-content:center;background:#111A22;color:#fff;font-family:serif'>"
                + "<div style='font-size:44px;letter-spacing:.08em'>DON&rsquo;T TRY</div>"
                + "<p style='font-family:sans-serif;font-size:20px;opacity:.75;margin-top:28px'>No connection to the internet.</p>"
                + "<p style='font-family:sans-serif;font-size:18px;opacity:.55'>Press OK to try again.</p></body></html>";
        web.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
    }

    private void setAwake(boolean on) {
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    /** Called from the web app. */
    private class Bridge {
        /** Keep the TV from dimming or starting its screensaver while a lecture plays. */
        @JavascriptInterface
        public void keepAwake(boolean on) {
            runOnUiThread(() -> setAwake(on));
        }

        @JavascriptInterface
        public int version() {
            return versionCode();
        }
    }

    /* ---------- Updates: downloaded from the site, installed with one confirmation ---------- */

    private int versionCode() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
        } catch (PackageManager.NameNotFoundException e) {
            return 0;
        }
    }

    private boolean canInstall() {
        return Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls();
    }

    private boolean tryStart(Intent i) {
        try {
            startActivity(i);
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        }
    }

    /** Looks for a newer TV app on the site and offers it with one question; quiet when up to date or offline. */
    private void checkForUpdate() {
        new Thread(() -> {
            try {
                JSONObject info = new JSONObject(fetchText(VERSION_INFO));
                int latest = info.optInt("versionCode", 0);
                final String apk = SITE + info.optString("apk", "/dont-try-tv.apk");
                final String notes = info.optString("notes", "");
                if (latest <= versionCode()) return;
                runOnUiThread(() -> {
                    if (isFinishing()) return;
                    new AlertDialog.Builder(this)
                            .setTitle("A new Don't Try is ready")
                            .setMessage((notes.isEmpty() ? "" : notes + "\n\n") + "It takes a few seconds. Don't Try closes when it's done; open it again.")
                            .setPositiveButton("Update", (d, w) -> downloadAndInstall(apk))
                            .setNegativeButton("Later", null)
                            .show();
                });
            } catch (Exception e) {
                // Offline or the site is busy: try again next time.
            }
        }).start();
    }

    private static String fetchText(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(8000);
        c.setReadTimeout(8000);
        c.setUseCaches(false);
        try (InputStream in = c.getInputStream()) {
            byte[] buf = new byte[8192];
            StringBuilder sb = new StringBuilder();
            int n;
            while ((n = in.read(buf)) > 0) sb.append(new String(buf, 0, n, "UTF-8"));
            return sb.toString();
        } finally {
            c.disconnect();
        }
    }

    private void downloadAndInstall(String url) {
        toast("Getting the new Don't Try…");
        new Thread(() -> {
            try {
                File apk = new File(getCacheDir(), "update.apk");
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(10000);
                c.setReadTimeout(30000);
                c.setUseCaches(false);
                try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(apk)) {
                    copy(in, out);
                } finally {
                    c.disconnect();
                }
                runOnUiThread(() -> install(apk));
            } catch (Exception e) {
                runOnUiThread(() -> toast("Couldn't download it just now. Try again in a moment."));
            }
        }).start();
    }

    private void install(File apk) {
        // It must really be newer than this app (the site's version note can run ahead of the file).
        PackageInfo info = getPackageManager().getPackageArchiveInfo(apk.getPath(), 0);
        if (info == null || !getPackageName().equals(info.packageName) || info.versionCode <= versionCode()) {
            toast("Don't Try is up to date");
            return;
        }
        if (!canInstall()) {
            pending().edit().putString("apk", apk.getPath()).apply();
            toast("Allow Don't Try, then press Back");
            Intent allow = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()));
            if (!tryStart(allow)) toast("Couldn't open the setting that allows installing");
            return;
        }
        try {
            PackageInstaller installer = getPackageManager().getPackageInstaller();
            PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            int id = installer.createSession(params);
            try (PackageInstaller.Session session = installer.openSession(id)) {
                try (InputStream in = new FileInputStream(apk); OutputStream out = session.openWrite("base.apk", 0, apk.length())) {
                    copy(in, out);
                    session.fsync(out);
                }
                Intent done = new Intent(this, MainActivity.class).setAction(ACTION_INSTALLED).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
                int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                PendingIntent pi = PendingIntent.getActivity(this, 1, done, flags);
                session.commit(pi.getIntentSender());
            }
        } catch (Exception e) {
            toast("Couldn't install it: " + e.getMessage());
        }
    }

    private void handleInstallResult(Intent intent) {
        if (intent == null || !ACTION_INSTALLED.equals(intent.getAction())) return;
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) tryStart(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } else if (status != PackageInstaller.STATUS_SUCCESS && status != PackageInstaller.STATUS_FAILURE_ABORTED) {
            String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            toast("The install didn't finish" + (msg == null ? "" : ": " + msg));
        }
        setIntent(new Intent(this, MainActivity.class));
    }

    private static void copy(InputStream in, OutputStream out) throws java.io.IOException {
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
    }

    private void toast(String text) {
        Toast.makeText(this, text, Toast.LENGTH_LONG).show();
    }
}
