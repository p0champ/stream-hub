package app.yggdrasil.tv;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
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
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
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
 * Yggdrasil for Google TV: the Yggdrasil web app in TV mode, plus a bridge that opens titles in the
 * streaming services' own TV apps. The web app is loaded live, so improvements arrive without reinstalling.
 *
 * Version 2 adds: HBO Max opening the title (any of its app packages, fresh at the title), updates from inside
 * the app (one confirmation), and the optional Yggdrasil button (the remote's Netflix button opens Yggdrasil),
 * which is a small separate app installed from here.
 */
public class MainActivity extends Activity {

    private static final String SITE = "https://yggdrasil-gray.vercel.app";
    private static final String HOME = SITE + "/?tv=1";
    private static final String VERSION_INFO = SITE + "/tv-app.json";
    private static final String ACTION_INSTALLED = "app.yggdrasil.tv.INSTALLED";
    static final String BUTTON_PACKAGE = "app.yggdrasil.tv.button";
    private static final String BUTTON_SERVICE = BUTTON_PACKAGE + "/" + BUTTON_PACKAGE + ".ButtonService";

    private WebView web;
    private boolean checkedForUpdate;

    /**
     * An install waiting for "Install unknown apps" to be allowed for Yggdrasil. Kept in preferences: changing that
     * permission restarts the app on Android 11+, so it has to survive the restart.
     */
    private SharedPreferences pending() {
        return getSharedPreferences("pending-install", MODE_PRIVATE);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#070B14"));
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // Halls, Heimdall's Watch, ratings
        s.setMediaPlaybackRequiresUserGesture(false); // trailers
        s.setUserAgentString(s.getUserAgentString() + " YggdrasilTV/" + versionCode());

        web.addJavascriptInterface(new Bridge(), "YggdrasilTV");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // Stay inside Yggdrasil; anything else (a trailer, a service link) goes to the right app.
                Uri uri = request.getUrl();
                if ("yggdrasil-gray.vercel.app".equals(uri.getHost())) return false;
                openExternal(uri.toString(), null);
                return true;
            }
        });

        setContentView(web);
        web.requestFocus(View.FOCUS_DOWN);
        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(HOME);
        handleInstallResult(getIntent());
    }

    @Override
    protected void onResume() {
        super.onResume();
        // Back from allowing "Install unknown apps": carry on with the install that was waiting for it.
        String waiting = pending().getString("apk", null);
        if (waiting != null && canInstall()) {
            boolean isButton = pending().getBoolean("button", false);
            pending().edit().clear().apply();
            File apk = new File(waiting);
            if (apk.exists()) install(apk, isButton);
        }
        if (!checkedForUpdate) {
            checkedForUpdate = true;
            checkForUpdate(false);
        }
        web.evaluateJavascript("window.dispatchEvent(new Event('ygg:tv-resume'))", null);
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

    /** Back on the remote: let the web app close dialogs or go back first; leave the app only from Home. */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK) {
            if (event.getAction() == KeyEvent.ACTION_UP) {
                web.evaluateJavascript("(window.__yggBack && window.__yggBack()) ? 'yes' : 'no'", result -> {
                    if (!"\"yes\"".equals(result)) finish();
                });
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    /** Called from the web app. */
    private class Bridge {
        /** Bifrost: open a title in the streaming service's own TV app. */
        @JavascriptInterface
        public void open(String json) {
            try {
                JSONObject o = new JSONObject(json);
                final String url = o.getString("url");
                final String service = o.optString("service", "");
                // Web links only: nothing else may be opened through the bridge.
                if (!url.startsWith("https://") && !url.startsWith("http://")) return;
                runOnUiThread(() -> openExternal(url, service));
            } catch (Exception e) {
                runOnUiThread(() -> toast("Couldn’t open that title"));
            }
        }

        /** This app's version, so the web app knows what the TV app can do. */
        @JavascriptInterface
        public int version() {
            return versionCode();
        }

        /** The Yggdrasil button: "off" (not installed), "installed" (not switched on yet) or "on". */
        @JavascriptInterface
        public String buttonState() {
            if (!installed(BUTTON_PACKAGE)) return "off";
            return buttonEnabled() ? "on" : "installed";
        }

        /** Set up the Yggdrasil button: install the small helper app if needed, then show where to switch it on. */
        @JavascriptInterface
        public void setUpButton() {
            runOnUiThread(() -> {
                if (installed(BUTTON_PACKAGE)) openAccessibilitySettings();
                else downloadAndInstall(SITE + "/yggdrasil-button.apk", true);
            });
        }

        /** Check for a newer version of the TV app now (Settings). */
        @JavascriptInterface
        public void checkForUpdates() {
            runOnUiThread(() -> checkForUpdate(true));
        }
    }

    /* ---------- Opening titles in the streaming apps ---------- */

    /** The services' TV app packages, in the order to try (HBO Max has had several). */
    private static String[] tvPackages(String service) {
        switch (service) {
            case "netflix": return new String[] {"com.netflix.ninja"};
            case "prime": return new String[] {"com.amazon.amazonvideo.livingroom"};
            case "disney": return new String[] {"com.disney.disneyplus"};
            case "hbomax": return new String[] {"com.wbd.stream", "com.wbd.hbomax", "com.hbo.hbonow"};
            case "appletv": return new String[] {"com.apple.atve.androidtv.appletv"};
            case "canal": return new String[] {"com.canal.android.canal"};
            case "viaplay": return new String[] {"com.viaplay.android"};
            default: return new String[0];
        }
    }

    private static String serviceFor(String url) {
        if (url.contains("netflix.com")) return "netflix";
        if (url.contains("primevideo.com")) return "prime";
        if (url.contains("disneyplus.com")) return "disney";
        if (url.contains("hbomax.com") || url.contains("max.com")) return "hbomax";
        if (url.contains("tv.apple.com")) return "appletv";
        if (url.contains("canalplus.com")) return "canal";
        if (url.contains("viaplay.")) return "viaplay";
        return null;
    }

    /** Prime's TV app expects app.primevideo.com/detail?gti=…; HBO Max's takes play.hbomax.com page links. */
    private static String forTv(String service, String url) {
        Uri u = Uri.parse(url);
        String path = u.getPath() == null ? "" : u.getPath();
        if ("prime".equals(service) && path.startsWith("/detail/amzn1.dv.gti")) {
            String gti = path.substring("/detail/".length()).replace("/", "");
            return "https://app.primevideo.com/detail?gti=" + gti + "&action=play";
        }
        if ("hbomax".equals(service) && u.getHost() != null && u.getHost().endsWith("max.com") && !path.startsWith("/search")) {
            return "https://play.hbomax.com" + path;
        }
        // Viaplay's TV app opens a title from its own viaplay:// address (as Viaplay gives JustWatch for TVs).
        if ("viaplay".equals(service) && u.getHost() != null && u.getHost().startsWith("viaplay.") && path.length() > 1) {
            return "viaplay://" + u.getHost() + path;
        }
        return url;
    }

    private String installedPackage(String service) {
        for (String p : tvPackages(service)) if (installed(p)) return p;
        return null;
    }

    private void openExternal(String url, String service) {
        if (service == null || service.isEmpty()) service = serviceFor(url);
        if (service == null || tvPackages(service).length == 0) {
            Intent any = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            if (!tryStart(any)) toast("No app on this TV can open that");
            return;
        }
        String pkg = installedPackage(service);
        if (pkg == null) {
            toast("That streaming app isn’t installed on this TV");
            return;
        }
        String target = forTv(service, url);

        // Netflix's TV app needs its launcher activity and source=30 to open a title instead of its home screen.
        if ("netflix".equals(service)) {
            Intent n = new Intent(Intent.ACTION_VIEW, Uri.parse(target.replace("https://", "http://")));
            n.setClassName(pkg, "com.netflix.ninja.MainActivity");
            n.putExtra("source", "30");
            n.addFlags(0x10808000);
            if (tryStart(n)) return;
        }
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(target));
        i.setPackage(pkg);
        i.addCategory(Intent.CATEGORY_BROWSABLE);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        // HBO Max, Disney+ and Apple TV ignore a link while they're already open (they just come to the front),
        // so start them afresh at the title. Prime Video handles links while open.
        if (!"prime".equals(service)) i.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK);
        if (tryStart(i)) return;

        // The app doesn't take this link (for example a search): open the app itself.
        Intent launch = getPackageManager().getLeanbackLaunchIntentForPackage(pkg);
        if (launch == null) launch = getPackageManager().getLaunchIntentForPackage(pkg);
        if (launch != null && tryStart(launch)) {
            Toast.makeText(this, "Search for the title in the app", Toast.LENGTH_LONG).show();
            return;
        }
        toast("That streaming app isn’t installed on this TV");
    }

    private boolean tryStart(Intent i) {
        try {
            startActivity(i);
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        }
    }

    /* ---------- Updates and the Yggdrasil button: downloaded from the site, installed with one confirmation ---------- */

    private int versionCode() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
        } catch (PackageManager.NameNotFoundException e) {
            return 0;
        }
    }

    private boolean installed(String pkg) {
        try {
            getPackageManager().getPackageInfo(pkg, 0);
            return true;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    private boolean buttonEnabled() {
        String on = Settings.Secure.getString(getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
        return on != null && on.contains(BUTTON_SERVICE);
    }

    private boolean canInstall() {
        return Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls();
    }

    /**
     * Looks for a newer TV app on the site; offers it with one question. On its own (at start) it stays quiet when
     * up to date or offline; asked from Settings, it says so.
     */
    private void checkForUpdate(boolean asked) {
        new Thread(() -> {
            try {
                JSONObject info = new JSONObject(fetchText(VERSION_INFO));
                int latest = info.optInt("versionCode", 0);
                final String apk = SITE + info.optString("apk", "/yggdrasil-tv.apk");
                final String notes = info.optString("notes", "");
                if (latest <= versionCode()) {
                    if (asked) runOnUiThread(() -> toast("Yggdrasil is up to date"));
                    return;
                }
                runOnUiThread(() -> {
                    if (isFinishing()) return;
                    new AlertDialog.Builder(this)
                            .setTitle("A new Yggdrasil is ready")
                            .setMessage((notes.isEmpty() ? "" : notes + "\n\n") + "It takes a few seconds. Yggdrasil closes when it’s done; open it again.")
                            .setPositiveButton("Update", (d, w) -> downloadAndInstall(apk, false))
                            .setNegativeButton("Later", null)
                            .show();
                });
            } catch (Exception e) {
                // Offline or the site is busy: try again next time.
                if (asked) runOnUiThread(() -> toast("Couldn’t check just now. Try again in a moment."));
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

    private void downloadAndInstall(String url, boolean isButton) {
        toast(isButton ? "Getting the Yggdrasil button…" : "Getting the new Yggdrasil…");
        new Thread(() -> {
            try {
                File apk = new File(getCacheDir(), isButton ? "button.apk" : "update.apk");
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(10000);
                c.setReadTimeout(30000);
                c.setUseCaches(false);
                try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(apk)) {
                    copy(in, out);
                } finally {
                    c.disconnect();
                }
                runOnUiThread(() -> install(apk, isButton));
            } catch (Exception e) {
                runOnUiThread(() -> toast("Couldn’t download it just now. Try again in a moment."));
            }
        }).start();
    }

    /**
     * Installs with Android's own installer session; Android shows one confirmation. The first time, Android asks
     * to allow Yggdrasil to install apps (a single switch), then the install carries on by itself.
     */
    private void install(File apk, boolean isButton) {
        // An update must really be newer than this app (the site's version note can run ahead of the file).
        if (!isButton) {
            PackageInfo info = getPackageManager().getPackageArchiveInfo(apk.getPath(), 0);
            if (info == null || !getPackageName().equals(info.packageName) || info.versionCode <= versionCode()) {
                toast("Yggdrasil is up to date");
                return;
            }
        }
        if (!canInstall()) {
            pending().edit().putString("apk", apk.getPath()).putBoolean("button", isButton).apply();
            toast("Allow Yggdrasil, then press Back");
            Intent allow = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()));
            if (!tryStart(allow)) toast("Couldn’t open the setting that allows installing");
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
                Intent done = new Intent(this, MainActivity.class)
                        .setAction(ACTION_INSTALLED)
                        .putExtra("button", isButton)
                        .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
                int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                PendingIntent pi = PendingIntent.getActivity(this, isButton ? 2 : 1, done, flags);
                session.commit(pi.getIntentSender());
            }
        } catch (Exception e) {
            toast("Couldn’t install it: " + e.getMessage());
        }
    }

    private void handleInstallResult(Intent intent) {
        if (intent == null || !ACTION_INSTALLED.equals(intent.getAction())) return;
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        boolean isButton = intent.getBooleanExtra("button", false);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) tryStart(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } else if (status == PackageInstaller.STATUS_SUCCESS) {
            if (isButton) {
                new AlertDialog.Builder(this)
                        .setTitle("Last step: switch it on")
                        .setMessage("A list opens next. Choose “Yggdrasil button”, switch it on, and confirm.")
                        .setPositiveButton("OK", (d, w) -> openAccessibilitySettings())
                        .show();
            }
        } else if (status != PackageInstaller.STATUS_FAILURE_ABORTED) {
            String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            toast("The install didn’t finish" + (msg == null ? "" : ": " + msg));
        }
        setIntent(new Intent(this, MainActivity.class));
    }

    private void openAccessibilitySettings() {
        // Straight to the button's own page where Android allows it; otherwise the list of services.
        if (Build.VERSION.SDK_INT >= 31) {
            Intent details = new Intent("android.settings.ACCESSIBILITY_DETAILS_SETTINGS")
                    .putExtra(Intent.EXTRA_COMPONENT_NAME, ComponentName.unflattenFromString(BUTTON_SERVICE).flattenToString());
            if (tryStart(details)) return;
        }
        if (!tryStart(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))) toast("Couldn’t open the TV’s settings");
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
