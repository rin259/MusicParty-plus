import client from './client';

const mailPath = (id) => `/api/rooms/${encodeURIComponent(id)}/mail`;

export const roomMailApi = {
    status: (id) => client.get(mailPath(id)),
    subscribe: (id, email, password) => client.post(`${mailPath(id)}/subscribe`, { email, password }, { timeout: 20000 }),
    unsubscribeByEmail: (id, email, password) => client.delete(`${mailPath(id)}/subscription`, { data: { email, password } }),
    summon: (id, password) => client.post(`${mailPath(id)}/summon`, { password }),
    confirm: (id, token) => client.post(`${mailPath(id)}/confirm`, { token }),
    unsubscribe: (id, token) => client.post(`${mailPath(id)}/unsubscribe`, { token })
};

export const roomsApi = {
    mine: () => client.get('/api/rooms/mine'),
    list: () => client.get('/api/rooms'),
    info: (id, signal) => client.get(`/api/rooms/${encodeURIComponent(id)}`, { signal }),
    create: (payload) => client.post('/api/rooms', payload),
    update: (id, payload) => client.patch(`/api/rooms/${encodeURIComponent(id)}`, payload),
    remove: (id) => client.delete(`/api/rooms/${encodeURIComponent(id)}`),
    verify: (id, password, signal) => client.post(`/api/rooms/${encodeURIComponent(id)}/verify`, { password }, { signal })
};
