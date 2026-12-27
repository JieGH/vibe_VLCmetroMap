package com.jielei.Xarxa;

import java.util.ArrayDeque;

/** Allows a few restarts in a stretch of time, so a page that ends its WebView every time cannot restart for ever. */
class RestartLimit {
    private final int max;
    private final long windowMs;
    private final ArrayDeque<Long> restarts = new ArrayDeque<>();

    RestartLimit(int max, long windowMs) {
        this.max = max;
        this.windowMs = windowMs;
    }

    boolean allow(long nowMs) {
        while (!restarts.isEmpty() && nowMs - restarts.peek() > windowMs) restarts.poll();
        if (restarts.size() >= max) return false;
        restarts.add(nowMs);
        return true;
    }
}
