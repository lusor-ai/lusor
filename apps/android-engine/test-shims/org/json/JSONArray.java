package org.json;

import java.util.ArrayList;
import java.util.List;

public class JSONArray {
    private final List<Object> values = new ArrayList<>();

    public JSONArray() {}

    public JSONArray put(Object value) {
        values.add(value);
        return this;
    }

    public int length() {
        return values.size();
    }

    public JSONObject getJSONObject(int index) throws JSONException {
        Object v = values.get(index);
        if (v instanceof JSONObject) return (JSONObject) v;
        throw new JSONException("Not a JSONObject at " + index);
    }
}
