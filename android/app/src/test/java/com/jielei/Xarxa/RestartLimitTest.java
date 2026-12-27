package com.jielei.Xarxa;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class RestartLimitTest {
    private final RestartLimit limit = new RestartLimit(3, 60_000);

    @Test
    public void allowsAFewRestartsAndThenStops() {
        assertTrue(limit.allow(0));
        assertTrue(limit.allow(5_000));
        assertTrue(limit.allow(10_000));
        assertFalse(limit.allow(15_000));
    }

    @Test
    public void oldRestartsDoNotCount() {
        limit.allow(0);
        limit.allow(5_000);
        limit.allow(10_000);
        assertTrue(limit.allow(60_001)); // the first one is over a minute ago
        assertFalse(limit.allow(60_002));
    }
}
