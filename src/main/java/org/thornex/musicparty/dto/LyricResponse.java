package org.thornex.musicparty.dto;

/**
 * 歌词接口返回结构：保留原文（lrc）与翻译（tlyric），不返回罗马音。
 */
public record LyricResponse(String lrc, String tlyric) {
    public static final LyricResponse EMPTY = new LyricResponse("", "");

    public LyricResponse {
        lrc = lrc == null ? "" : lrc;
        tlyric = tlyric == null ? "" : tlyric;
    }
}
