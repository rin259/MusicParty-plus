import { Client } from '@stomp/stompjs';

class SocketService {
    constructor() {
        this.client = null;
        this.connected = false;
        this.stompConfig = null;
        this.reconnectPromise = null;
    }

    /**
     * 初始化连接
     * @param {Object} authHeaders - { 'user-name':..., 'user-token':..., 'room-password':... }
     * @param {Object} callbacks - 回调函数集合
     * @param {Function} callbacks.onConnect - 连接成功
     * @param {Function} callbacks.onDisconnect - 连接断开
     * @param {Function} callbacks.onStompError - STOMP 错误 (如密码错误)
     * @param {Object} subscriptions - 订阅配置 { topic: callbackFn }
     */
    connect(authHeaders, callbacks, subscriptions) {
        // 避免重复连接
        if (this.client && this.client.active) return;

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const brokerURL = `${protocol}//${window.location.host}/ws`;

        const client = new Client({
            brokerURL,
            connectHeaders: authHeaders,
            heartbeatIncoming: 10000,
            heartbeatOutgoing: 10000,
            reconnectDelay: 2000,

            onConnect: (frame) => {
                if (this.client !== client) return;
                this.connected = true;

                // 1. 注册所有订阅
                Object.entries(subscriptions).forEach(([topic, handler]) => {
                    client.subscribe(topic, (message) => {
                        if (this.client !== client) return;
                        const body = JSON.parse(message.body);
                        handler(body);
                    });
                });

                // 2. 触发连接成功回调
                if (callbacks.onConnect) callbacks.onConnect(frame);
            },

            // 监听非正常关闭 (如网络中断、服务器重启)
            onWebSocketClose: (event) => {
                if (this.client !== client) return;
                console.warn('WebSocket connection closed.');
                this.connected = false;
                // 触发断开回调，让 Store 感知状态变化
                if (callbacks.onDisconnect) callbacks.onDisconnect(event);
            },

            onDisconnect: () => {
                if (this.client !== client) return;
                this.connected = false;
                if (callbacks.onDisconnect) callbacks.onDisconnect();
            },

            onStompError: (frame) => {
                if (this.client !== client) return;
                console.error('STOMP Error:', frame.body);
                if (callbacks.onStompError) callbacks.onStompError(frame);
            }
        });

        this.client = client;
        client.activate();
    }

    /**
     * 发送指令 (通用)
     * @param {string} destination - 目标地址 (来自 WS_DEST)
     * @param {Object} body - 消息体
     */
    send(destination, body = {}) {
        if (this.client && this.connected) {
            this.client.publish({ destination, body: JSON.stringify(body) });
        } else {
            console.warn('Socket not connected, cannot send:', destination);
        }
    }

    /**
     * 强制重连 (用于网络恢复或从后台切回时)
     */
    forceReconnect(force = false) {
        const client = this.client;
        if (!client || this.reconnectPromise || (!force && client.active)) return this.reconnectPromise;

        console.log('Rebuilding socket after network or background suspension...');
        const reconnectPromise = Promise.resolve()
            .then(() => client.active ? client.deactivate({ force: true }) : undefined)
            .catch((error) => console.warn('Socket reset failed:', error))
            .then(() => {
                if (this.client === client && !client.active) {
                    client.activate();
                }
            })
            .finally(() => {
                if (this.reconnectPromise === reconnectPromise) {
                    this.reconnectPromise = null;
                }
            });
        this.reconnectPromise = reconnectPromise;
        return reconnectPromise;
    }

    /**
     * 断开连接
     */
    disconnect() {
        const client = this.client;
        if (!client) return;
        this.client = null;
        this.connected = false;
        this.reconnectPromise = null;
        client.deactivate({ force: true });
    }
}

// 导出单例
export const socketService = new SocketService();
