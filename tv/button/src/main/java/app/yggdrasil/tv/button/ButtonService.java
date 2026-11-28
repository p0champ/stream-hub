package app.yggdrasil.tv.button;

import android.accessibilityservice.AccessibilityService;
import android.content.Intent;
import android.util.Log;
import android.view.KeyEvent;
import android.view.accessibility.AccessibilityEvent;

/**
 * The Yggdrasil button: the remote's Netflix button opens Yggdrasil instead of Netflix.
 *
 * Android lets an accessibility service see remote buttons before the TV acts on them. This one looks at a
 * single button (the Netflix button, KEYCODE_BUTTON_4 on the Chromecast with Google TV remote, per the remote's
 * key layout) and lets every other key through untouched. Yggdrasil still opens Netflix titles through Bifrost.
 */
public class ButtonService extends AccessibilityService {

    /** The Netflix button on the Google TV remotes (key layouts Vendor_0957_Product_0001/0031: usage 0x0c0078). */
    static final int NETFLIX_BUTTON = KeyEvent.KEYCODE_BUTTON_4;

    @Override
    protected void onServiceConnected() {
        Log.i("YggdrasilButton", "on");
    }

    @Override
    protected boolean onKeyEvent(KeyEvent event) {
        if (event.getKeyCode() != NETFLIX_BUTTON) return false;
        Log.i("YggdrasilButton", "Netflix button " + (event.getAction() == KeyEvent.ACTION_DOWN ? "down" : "up"));
        // Take both the press and the release, so the TV doesn't also open Netflix; act on the release.
        if (event.getAction() == KeyEvent.ACTION_UP && event.getRepeatCount() == 0) openYggdrasil();
        return true;
    }

    private void openYggdrasil() {
        Intent i = getPackageManager().getLeanbackLaunchIntentForPackage("app.yggdrasil.tv");
        if (i == null) i = getPackageManager().getLaunchIntentForPackage("app.yggdrasil.tv");
        if (i == null) return;
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        try {
            startActivity(i);
        } catch (RuntimeException ignored) {
            // Yggdrasil was removed: nothing to open.
        }
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // Not used: the button only needs key events.
    }

    @Override
    public void onInterrupt() {
    }
}
