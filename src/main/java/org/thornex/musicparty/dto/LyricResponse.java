package org.thornex.musicparty.dto;

/**
 * 歌词接口返回结构：保留原文（lrc）、行级翻译（tlyric）、逐字歌词（yrc）、逐字对齐翻译（ytlrc）
 * 以及 Apple Music / AMLL 逐音节 TTML（ttml），不返回罗马音。
 */
public record LyricResponse(String lrc, String tlyric, String yrc, String ytlrc, String ttml) {
    public static final LyricResponse EMPTY = new LyricResponse("", "", "", "", "");

    public LyricResponse(String lrc, String tlyric) {
        this(lrc, tlyric, "", "", "");
    }

    public LyricResponse(String lrc, String tlyric, String yrc, String ytlrc) {
        this(lrc, tlyric, yrc, ytlrc, "");
    }

    public LyricResponse {
        lrc = lrc == null ? "" : lrc;
        tlyric = tlyric == null ? "" : tlyric;
        yrc = yrc == null ? "" : yrc;
        ytlrc = ytlrc == null ? "" : ytlrc;
        ttml = ttml == null ? "" : ttml;
    }

    public boolean isEmpty() {
        return lrc.isBlank() && tlyric.isBlank() && yrc.isBlank() && ytlrc.isBlank() && ttml.isBlank();
    }
}
