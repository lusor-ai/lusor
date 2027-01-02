package android.os;

import java.util.HashMap;
import java.util.Map;

public final class Bundle {
    private final Map<String, Object> values = new HashMap<>();

    public Bundle() {}

    public boolean containsKey(String key) { return values.containsKey(key); }

    public Object get(String key) { return values.get(key); }

    public boolean getBoolean(String key, boolean fallback) {
        Object v = values.get(key);
        return v instanceof Boolean ? (Boolean) v : fallback;
    }

    public int getInt(String key) {
        Object v = values.get(key);
        return v instanceof Integer ? (Integer) v : 0;
    }

    public void putInt(String key, int value) { values.put(key, value); }

    public Parcelable[] getParcelableArray(String key) { return (Parcelable[]) values.get(key); }

    public void putParcelableArray(String key, Parcelable[] value) { values.put(key, value); }
}
