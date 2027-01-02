package org.json;

import java.util.LinkedHashMap;
import java.util.Map;

public class JSONObject {
    public static final Object NULL = new Object() {
        @Override
        public boolean equals(Object o) {
            return o == this || o == null;
        }

        @Override
        public String toString() {
            return "null";
        }
    };

    private final Map<String, Object> values = new LinkedHashMap<>();

    public JSONObject() {}

    public JSONObject put(String name, Object value) throws JSONException {
        if (name == null) throw new JSONException("null key");
        if (value == null) {
            values.remove(name);
        } else {
            values.put(name, value);
        }
        return this;
    }

    public JSONObject put(String name, int value) throws JSONException {
        return put(name, Integer.valueOf(value));
    }

    public JSONObject put(String name, boolean value) throws JSONException {
        return put(name, Boolean.valueOf(value));
    }

    public JSONObject put(String name, double value) throws JSONException {
        return put(name, Double.valueOf(value));
    }

    public boolean has(String name) {
        return values.containsKey(name);
    }

    public boolean isNull(String name) {
        Object v = values.get(name);
        return v == null || v == NULL;
    }

    public String getString(String name) throws JSONException {
        Object v = values.get(name);
        if (v == null || v == NULL) throw new JSONException("No value for " + name);
        return String.valueOf(v);
    }

    public String optString(String name, String fallback) {
        Object v = values.get(name);
        if (v == null || v == NULL) return fallback;
        return String.valueOf(v);
    }

    public boolean optBoolean(String name, boolean fallback) {
        Object v = values.get(name);
        return v instanceof Boolean ? (Boolean) v : fallback;
    }

    public int optInt(String name, int fallback) {
        Object v = values.get(name);
        return v instanceof Number ? ((Number) v).intValue() : fallback;
    }

    public JSONObject optJSONObject(String name) {
        Object v = values.get(name);
        return v instanceof JSONObject ? (JSONObject) v : null;
    }

    public JSONArray getJSONArray(String name) throws JSONException {
        Object v = values.get(name);
        if (v instanceof JSONArray) return (JSONArray) v;
        throw new JSONException("No JSONArray for " + name);
    }

    public JSONObject getJSONObject(String name) throws JSONException {
        Object v = values.get(name);
        if (v instanceof JSONObject) return (JSONObject) v;
        throw new JSONException("No JSONObject for " + name);
    }

    public int getInt(String name) throws JSONException {
        Object v = values.get(name);
        if (v instanceof Number) return ((Number) v).intValue();
        throw new JSONException("No int for " + name);
    }

    public boolean getBoolean(String name) throws JSONException {
        Object v = values.get(name);
        if (v instanceof Boolean) return (Boolean) v;
        throw new JSONException("No boolean for " + name);
    }
}
