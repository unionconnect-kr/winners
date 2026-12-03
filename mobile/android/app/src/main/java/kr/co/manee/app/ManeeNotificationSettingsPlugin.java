package kr.co.manee.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ManeeNotificationSettings")
public class ManeeNotificationSettingsPlugin extends Plugin {
    @PluginMethod public void state(PluginCall call) {
        JSObject result = new JSObject();
        result.put("enabled", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        call.resolve(result);
    }
    @PluginMethod public void open(PluginCall call) {
        try {
            String app = getContext().getPackageName();
            Intent intent = Build.VERSION.SDK_INT >= 26
                ? new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, app)
                : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + app));
            getActivity().startActivity(intent);
            call.resolve();
        } catch (RuntimeException ex) {
            call.reject("알림 설정을 열 수 없어요.");
        }
    }
}
