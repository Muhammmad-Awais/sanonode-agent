import { authStorage } from './authStorage';

const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

const request = async (path, options = {}) => {
    const accessToken = authStorage.getAccessToken();
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    const response = await fetch(`${API_URL}${cleanPath}`, {
        ...options,
        credentials: 'include',
        headers: {
            'Content-Type': 'application/json',
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
            ...(options.headers || {}),
        },
    });

    if (!response.ok) {
        if (response.status === 401) {
            authStorage.clearSession();
            throw new Error('Your session has expired. Please sign in again.');
        }
        throw new Error('Request failed.');
    }

    return response.status === 204 ? null : response.json();
};

const toPageParams = (page, pageSize) => {
    const params = new URLSearchParams();
    if (page) params.set('page', String(page));
    if (pageSize) params.set('pageSize', String(pageSize));
    const query = params.toString();
    return query ? `?${query}` : '';
};

export const userApi = {
    /**
     * GET /users?page=&pageSize=
     * Returns { items: [...], page, pageSize, totalCount }
     */
    async getUsers(page = 1, pageSize = 50) {
        return request(`/users${toPageParams(page, pageSize)}`);
    },

    /**
     * GET /users/{userId}
     */
    async getUser(userId) {
        return request(`/users/${userId}`);
    },

    /**
     * POST /users
     * Body: { fullName, email, password, role }
     */
    async createUser(payload) {
        return request('/users', {
            method: 'POST',
            body: JSON.stringify(payload),
        });
    },

    /**
     * PUT /users/{userId}
     * Body: { fullName, email, defaultPracticeId }
     */
    async updateUser(userId, payload) {
        return request(`/users/${userId}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
        });
    },

    /**
     * DELETE /users/{userId}
     */
    async deleteUser(userId) {
        return request(`/users/${userId}`, { method: 'DELETE' });
    },

    /**
     * GET /practices/{practiceId}/users
     */
    async getPracticeUsers(practiceId, page = 1, pageSize = 50) {
        return request(`/practices/${practiceId}/users${toPageParams(page, pageSize)}`);
    },

    /**
     * POST /practices/{practiceId}/users
     */
    async createPracticeUser(practiceId, payload) {
        return request(`/practices/${practiceId}/users`, {
            method: 'POST',
            body: JSON.stringify(payload),
        });
    },
};
