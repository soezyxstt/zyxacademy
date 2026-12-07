package com.zyx.academy;

import android.content.Intent;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "CourseShortcuts")
public final class CourseShortcutsPlugin extends Plugin {
    private static final Pattern COURSE_ID = Pattern.compile("[A-Za-z0-9_-]{1,128}");
    private static final int MAX_PNG_BYTES = 160 * 1024;
    private static final int MAX_ICON_SIDE = 192;

    private String channelHost() {
        String appId = getContext().getPackageName();
        if ("com.zyx.academy.nightly".equals(appId)) return "app-staging.zyxacademy.com";
        if ("com.zyx.academy".equals(appId)) return "app.zyxacademy.com";
        return null;
    }

    private ShortcutManager supportedManager() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || channelHost() == null) return null;
        ShortcutManager manager = getContext().getSystemService(ShortcutManager.class);
        return manager != null && manager.isRequestPinShortcutSupported() ? manager : null;
    }

    @PluginMethod
    public void isSupported(PluginCall call) {
        JSObject result = new JSObject();
        result.put("supported", supportedManager() != null);
        call.resolve(result);
    }

    @PluginMethod
    public void create(PluginCall call) {
        ShortcutManager manager = supportedManager();
        if (manager == null) {
            resolveStatus(call, "unsupported");
            return;
        }

        String id = call.getString("courseId", "");
        String label = call.getString("label", "").trim();
        String base64 = call.getString("iconPng", "");
        if (!COURSE_ID.matcher(id).matches() || label.isEmpty()
                || label.codePointCount(0, label.length()) > 40
                || label.codePoints().anyMatch(Character::isISOControl)
                || base64.isEmpty() || base64.length() > ((MAX_PNG_BYTES + 2) / 3) * 4) {
            call.reject("Invalid course shortcut input", "INVALID_SHORTCUT");
            return;
        }
        Bitmap bitmap = decodeIcon(base64);
        if (bitmap == null) {
            call.reject("Invalid course shortcut icon", "INVALID_SHORTCUT_ICON");
            return;
        }

        Uri deepLink = new Uri.Builder().scheme("https").authority(channelHost())
                .appendPath("courses").appendPath(id).build();
        Intent intent = new Intent(Intent.ACTION_VIEW, deepLink, getContext(), MainActivity.class);
        try {
            ShortcutInfo shortcut = new ShortcutInfo.Builder(getContext(), "course-" + id)
                    .setShortLabel(label).setIcon(Icon.createWithAdaptiveBitmap(bitmap)).setIntent(intent).build();
            // The launcher can still decline after accepting this request.
            resolveStatus(call, manager.requestPinShortcut(shortcut, null) ? "requested" : "unsupported");
        } catch (RuntimeException error) {
            call.reject("Android could not request the course shortcut", "SHORTCUT_REQUEST_FAILED");
        }
    }

    private static void resolveStatus(PluginCall call, String status) {
        JSObject result = new JSObject();
        result.put("status", status);
        call.resolve(result);
    }

    private static Bitmap decodeIcon(String base64) {
        final byte[] bytes;
        try {
            bytes = Base64.decode(base64, Base64.NO_WRAP);
        } catch (IllegalArgumentException malformed) {
            return null;
        }
        if (bytes.length < 8 || bytes.length > MAX_PNG_BYTES
                || (bytes[0] & 0xff) != 0x89 || bytes[1] != 0x50 || bytes[2] != 0x4e || bytes[3] != 0x47
                || bytes[4] != 0x0d || bytes[5] != 0x0a || bytes[6] != 0x1a || bytes[7] != 0x0a) return null;

        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
        if (!"image/png".equals(bounds.outMimeType) || bounds.outWidth < 1 || bounds.outHeight < 1
                || bounds.outWidth > MAX_ICON_SIDE || bounds.outHeight > MAX_ICON_SIDE) return null;
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
    }
}
