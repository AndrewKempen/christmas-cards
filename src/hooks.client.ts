import type { HandleClientError } from '@sveltejs/kit/hooks';
import { isNetworkError, SIGNED_OUT_MESSAGE } from '#lib/signed-out.js';

export const handleError: HandleClientError = ({ error }) => {
	if (isNetworkError(error)) return { message: SIGNED_OUT_MESSAGE };
};
