package org.thornex.musicparty.dto;

/**
 * 歌词接口返回结构：保留原文（lrc）、行级翻译（tlyric）、逐字歌词（yrc）及逐字对齐翻译（ytlrc），不返回罗马音。
 */
public record LyricResponse(String lrc, String tlyric, String yrc, String ytlrc) {
    public static final LyricResponse EMPTY = new LyricResponse("", "", "", "");

    public LyricResponse(String lrc, String tlyric) {
        this(lrc, tlyric, "", "");
    }

    public LyricResponse {
        lrc = lrc == null ? "" : lrc;
        tlyric = tlyric == null ? "" : tlyric;
        yrc = yrc == null ? "" : yrc;
        ytlrc = ytlrc == null ? "" : ytlrc;
    }
}
