package com.aryeh95.sweep.car;

import android.content.SharedPreferences;

import androidx.annotation.NonNull;
import androidx.car.app.CarContext;
import androidx.car.app.Screen;
import androidx.car.app.model.Action;
import androidx.car.app.model.Header;
import androidx.car.app.model.ItemList;
import androidx.car.app.model.ListTemplate;
import androidx.car.app.model.Row;
import androidx.car.app.model.Template;
import androidx.car.app.model.Toggle;

/** Keep driving preferences separate from the phone map. */
final class LayerScreen extends Screen {
    private final Runnable changed;

    LayerScreen(CarContext context, Runnable changed) {
        super(context);
        this.changed = changed;
    }

    static SharedPreferences prefs(CarContext car) {
        return car.getSharedPreferences("sweep_drive", 0);
    }

    private Row option(String key, String title, boolean initial) {
        SharedPreferences prefs = prefs(getCarContext());
        Toggle toggle = new Toggle.Builder(checked -> {
            prefs.edit().putBoolean(key, checked).apply();
            changed.run();
            invalidate();
        }).setChecked(prefs.getBoolean(key, initial)).build();
        return new Row.Builder().setTitle(title).setToggle(toggle).build();
    }

    @NonNull
    @Override
    public Template onGetTemplate() {
        ItemList list = new ItemList.Builder()
                .addItem(option("warnings", "Weather warnings", true))
                .addItem(option("tracks", "Storm tracks", false))
                .addItem(option("lightning", "Lightning", false))
                .addItem(option("precip", "Rain, snow & ice", false))
                .build();
        return new ListTemplate.Builder()
                .setHeader(new Header.Builder().setTitle("Radar layers")
                        .setStartHeaderAction(Action.BACK).build())
                .setSingleList(list)
                .build();
    }
}
