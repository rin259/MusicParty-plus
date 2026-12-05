package org.thornex.musicparty.service;

import org.junit.jupiter.api.Test;
import org.thornex.musicparty.config.AppProperties;
import static org.assertj.core.api.Assertions.assertThat;

/** 单轮传输预算要短于总截止，否则外层取消会抢在保存断点之前。 */
class TransferBudgetTest {

    @Test
    void defaultTransferBudgetIsShortEnoughToLeaveRoomForResume() {
        AppProperties props = new AppProperties();
        long budget = props.getPreparation().getTransferTimeoutSeconds();
        long task = props.getPreparation().getTaskTimeoutSeconds();

        assertThat(budget).isEqualTo(25);
        // 至少能容纳两轮传输 + 退避，断点才有意义
        assertThat(task).isGreaterThan(budget * 2);
    }
}
