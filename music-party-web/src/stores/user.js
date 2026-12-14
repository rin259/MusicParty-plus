import { defineStore } from 'pinia';
import { ref, watch } from 'vue';
import { STORAGE_KEYS } from '../constants/keys';

import { useAccountStore } from './account';

export const useUserStore = defineStore('user', () => {
    const onlineUsers = ref([]);
    const account = useAccountStore();
    const userToken = ref(null);

    const isAuthPassed = ref(false);

    // 启动时：严格从 LocalStorage 读取，默认值只在这里设定一次
    const storageName = localStorage.getItem(STORAGE_KEYS.USERNAME);
    const currentUser = ref({
        name: storageName || '游客',
        sessionId: ''
    });

    const bindings = ref(JSON.parse(localStorage.getItem(STORAGE_KEYS.BINDINGS) || '{}'));
    // 绑定账号的展示信息（名字/头像）。只用于「已绑定」状态的可读性——
    // 之前那里只显示一串 handle，用户无法确认自己绑的是谁。
    const bindingProfiles = ref(JSON.parse(localStorage.getItem(STORAGE_KEYS.BINDING_PROFILES) || '{}'));
    // 全局状态：控制改名弹窗显示
    const showNameModal = ref(false);

    let onNameSetCallback;
    watch(showNameModal, open => {
        if (!open) onNameSetCallback = null;
    }, { flush: 'sync' });

    const isGuest = ref(!storageName);

    // 核心方法：将 SessionID 翻译成名字
    const resolveName = (id, fallbackName) => {
        if (!id) return 'Unknown';
        if (id === 'ADMIN') return 'AUTO_DJ';

        // 如果 ID 是我自己 (比较 Token)
        if (id === userToken.value) return currentUser.value.name;

        // 否则去在线列表里找 (通过 u.token 匹配)
        const u = onlineUsers.value.find(u => u.token === id);

        return u ? u.name : (fallbackName || 'Unknown Agent');
    };

    /**
     * 2. 初始化用户身份 (来自 /app/user/me)
     * 逻辑：对比服务器认为的名字 (serverName) 和我本地存储的名字
     * serverIsGuest: 后端返回的当前是否为游客状态
     */
    const initUser = (sessionId, serverName, serverIsGuest, actor, renameConfirmed = false) => {
        currentUser.value.sessionId = sessionId;
        userToken.value = actor || null;
        if (account.profile) {
            showNameModal.value = false;
            currentUser.value.name = account.profile.name;
            isGuest.value = false;
            return;
        }

        // 1. 同步名字
        if (serverName) {
            currentUser.value.name = serverName;
        }

        // 2. 同步身份状态 (以服务端为准)
        if (serverIsGuest !== undefined) {
            // 状态变更检测: Guest -> User (转正)
            if (isGuest.value && !serverIsGuest) {
                console.log("Identity upgraded to User");
                isGuest.value = false;
            }
            // 状态变更检测: User -> Guest (降级/重置)
            else if (!isGuest.value && serverIsGuest) {
                console.log("Identity degraded to Guest");
                isGuest.value = true;
                localStorage.removeItem(STORAGE_KEYS.USERNAME);
            }
        }

        // 3. 如果是正式用户，确保本地存储名字与服务端一致 (处理去重后缀)
        if (!isGuest.value && serverName) {
            localStorage.setItem(STORAGE_KEYS.USERNAME, serverName);
            const resume = renameConfirmed && onNameSetCallback;
            showNameModal.value = false;
            if (resume) resume();
        }

        return false;
    };

    const setOnlineUsers = (users) => {
        onlineUsers.value = users;
    };

    const updateBinding = (platform, accountId) => {
        bindings.value[platform] = accountId;
        localStorage.setItem(STORAGE_KEYS.BINDINGS, JSON.stringify(bindings.value));
        if (!accountId && bindingProfiles.value[platform]) {
            delete bindingProfiles.value[platform];
            localStorage.setItem(STORAGE_KEYS.BINDING_PROFILES, JSON.stringify(bindingProfiles.value));
        }
    };

    const saveBindingProfile = (platform, profile) => {
        if (!platform || !profile) return;
        bindingProfiles.value = {
            ...bindingProfiles.value,
            [platform]: { name: profile.name || '', avatarUrl: profile.avatarUrl || '' }
        };
        localStorage.setItem(STORAGE_KEYS.BINDING_PROFILES, JSON.stringify(bindingProfiles.value));
    };

    const setPostNameAction = (fn) => {
        onNameSetCallback = fn;
    }

    const resetAuthentication = () => {
        isAuthPassed.value = false;
        localStorage.removeItem(STORAGE_KEYS.ROOM_PASSWORD);// 清除本地保存的旧密码
    };

    return {
        onlineUsers,
        currentUser,
        bindings,
        bindingProfiles,
        saveBindingProfile,
        initUser,
        setOnlineUsers,
        updateBinding,
        isGuest,
        showNameModal,
        resolveName,
        userToken,
        setPostNameAction,
        isAuthPassed,
        resetAuthentication
    };
});
