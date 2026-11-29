package kr.co.manee.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ManeeStaffInvite")
public class ManeeStaffInvitePlugin extends Plugin {
    @PluginMethod
    public void share(PluginCall call) {
        String text = call.getString("text");
        if (text == null || text.trim().isEmpty()) {
            call.reject("초대 문구를 확인해 주세요.");
            return;
        }
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("text/plain");
        send.putExtra(Intent.EXTRA_TEXT, text);
        getActivity().runOnUiThread(() -> {
            try {
                getActivity().startActivity(Intent.createChooser(send, "직원 초대 보내기"));
                call.resolve();
            } catch (ActivityNotFoundException error) {
                call.reject("공유할 앱을 열지 못했어요.");
            }
        });
    }
}
