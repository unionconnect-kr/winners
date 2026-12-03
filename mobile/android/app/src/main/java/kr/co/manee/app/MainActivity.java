package kr.co.manee.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ManeeReportFilesPlugin.class);
        registerPlugin(ManeeStaffInvitePlugin.class);
        registerPlugin(ManeeSecureAuthPlugin.class);
        registerPlugin(ManeePlayBillingPlugin.class);
        registerPlugin(ManeeAppUpdatePlugin.class);
        registerPlugin(ManeeNotificationSettingsPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
