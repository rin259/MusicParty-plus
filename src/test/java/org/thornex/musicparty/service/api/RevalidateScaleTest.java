package org.thornex.musicparty.service.api;

import org.junit.jupiter.api.Test;
import java.util.ArrayList;
import java.util.List;
import static org.assertj.core.api.Assertions.assertThat;

/** 刷新的请求体与探测次数不能随歌单规模增长。 */
class RevalidateScaleTest {

    private static IMusicApiService.RevalidateCursor cursor(int size) {
        List<String> probes = new ArrayList<>();
        for (double ratio : new double[]{0, 0.25, 0.5, 0.75, 1}) {
            probes.add(String.valueOf((int) Math.floor((size - 1) * ratio)));
        }
        return new IMusicApiService.RevalidateCursor(String.valueOf(size - 1), size, probes);
    }

    @Test
    void cursorCarriesAConstantAmountOfDataAtAnySize() {
        int small = cursor(30).probes().size();
        int large = cursor(20_000).probes().size();
        assertThat(small).isEqualTo(large).isEqualTo(5);
    }

    /** 探针逐次收敛：每次只挪一页，12 次内必定停下，不会把万级歌单翻完。 */
    @Test
    void probingIsBoundedEvenWhenTheAnchorIsGone() {
        var anchor = new IMusicApiService.RevalidateAnchor(cursor(10_000), 20);
        List<org.thornex.musicparty.dto.Music> strangerPage = new ArrayList<>();
        for (int i = 0; i < 20; i++) strangerPage.add(new org.thornex.musicparty.dto.Music(
                "x" + i, "n", List.of("a"), 1000, "p", ""));

        int hops = 0;
        while (!anchor.exhausted()) {
            anchor.recordProbe(strangerPage, anchor.nextProbe());
            hops++;
        }
        assertThat(hops).isLessThanOrEqualTo(12);
        assertThat(anchor.found()).isFalse();
    }

    @Test
    void anchorFoundAtAnyDepthIsRecordedExactly() {
        var anchor = new IMusicApiService.RevalidateAnchor(cursor(5000), 20);
        List<org.thornex.musicparty.dto.Music> page = new ArrayList<>();
        page.add(new org.thornex.musicparty.dto.Music("a", "n", List.of(), 1, "p", ""));
        page.add(new org.thornex.musicparty.dto.Music("4999", "n", List.of(), 1, "p", ""));

        anchor.observe(page, 4998);

        assertThat(anchor.found()).isTrue();
        assertThat(anchor.position()).isEqualTo(4999);
    }
}
