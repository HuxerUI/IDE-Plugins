package org.huxerui.jetbrains.run;

import org.huxerui.jetbrains.PlatformNames;

import java.util.List;

public record HuxerUIDevice(String platform, String id, String name, String state, List<String> abis, String kind) {
    public HuxerUIDevice {
        abis = abis == null ? List.of() : List.copyOf(abis);
        kind = kind == null ? "" : kind;
    }

    public HuxerUIDevice(String platform, String id, String name, String state) {
        this(platform, id, name, state, List.of(), "");
    }

    public HuxerUIDevice(String platform, String id, String name, String state, List<String> abis) {
        this(platform, id, name, state, abis, "");
    }

    public boolean IsReady() {
        return state.equals("ready");
    }

    public boolean IsPhysicalIos() {
        return platform.equals("ios") && kind.equals("physical");
    }

    public boolean IsIosSimulator() {
        return platform.equals("ios") && kind.equals("simulator");
    }

    public String DisplayName() {
        String platform_name = PlatformNames.DisplayName(platform);
        return name.isBlank() ? platform_name + " — " + id : platform_name + " — " + name;
    }
}
