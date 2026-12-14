/**
 * The card season a date belongs to. Cards that go out in early January still
 * count towards the previous Christmas.
 */
export const seasonFor = (date = new Date()) =>
	date.getMonth() === 0 ? date.getFullYear() - 1 : date.getFullYear();

export const statusLabels = {
	pending: 'Not sent yet',
	hand_delivered: 'Hand delivered',
	to_mail: 'To mail',
	mailed: 'Mailed',
	returned: 'Mail came back',
	skipped: 'Skipping this year'
} as const;

export const formatAddress = (r: {
	address1: string;
	address2: string;
	city: string;
	state: string;
	zip: string;
	country: string;
}) => {
	const cityLine = [r.city, [r.state, r.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
	return [r.address1, r.address2, cityLine, r.country].filter(Boolean);
};
