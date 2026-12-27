package com.aryeh95.sweep.car;

import android.content.Intent;
import android.content.res.Configuration;
import android.content.pm.ApplicationInfo;

import androidx.annotation.NonNull;
import androidx.car.app.CarAppService;
import androidx.car.app.Screen;
import androidx.car.app.Session;
import androidx.car.app.validation.HostValidator;

/** Entry point Android Auto binds to. */
public class SweepCarService extends CarAppService {
    @NonNull
    @Override
    public HostValidator createHostValidator() {
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            return HostValidator.ALLOW_ALL_HOSTS_VALIDATOR;
        }
        return new HostValidator.Builder(getApplicationContext())
                .addAllowedHosts(androidx.car.app.R.array.hosts_allowlist_sample)
                .build();
    }

    @NonNull
    @Override
    public Session onCreateSession() {
        return new Session() {
            private RadarScreen radar;

            @Override
            public void onCarConfigurationChanged(@NonNull Configuration configuration) {
                if (radar != null) radar.onThemeChanged();
            }

            @NonNull
            @Override
            public Screen onCreateScreen(@NonNull Intent intent) {
                radar = new RadarScreen(getCarContext());
                return radar;
            }
        };
    }
}
