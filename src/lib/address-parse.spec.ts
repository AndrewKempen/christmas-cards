import { describe, expect, it } from 'vitest';
import { parseAddress } from './address-parse.js';

const us = (address1: string, address2: string, city: string, state: string, zip: string) => ({
	address1,
	address2,
	city,
	state,
	zip,
	country: ''
});

describe('parseAddress', () => {
	it('leaves a plain street alone', () => {
		expect(parseAddress('123 Main St')).toBeNull();
		expect(parseAddress('123 Main St, Apt 4')).toBeNull();
		expect(parseAddress('PO Box 55')).toBeNull();
		expect(parseAddress('')).toBeNull();
		expect(parseAddress('1600 Pennsylvania Avenue NW')).toBeNull();
	});

	it('splits US addresses on lines or commas', () => {
		const want = us('123 Main St', '', 'Springfield', 'IL', '62701');
		expect(parseAddress('123 Main St\nSpringfield, IL 62701')).toEqual(want);
		expect(parseAddress('123 Main St, Springfield, IL 62701')).toEqual(want);
		expect(parseAddress('123 Main St, Springfield IL 62701')).toEqual(want);
		expect(parseAddress('123 Main St, Springfield, IL, 62701')).toEqual(want);
		expect(parseAddress('123 Main St, Springfield, Illinois 62701, USA')).toEqual(want);
		expect(parseAddress('123 Main St\r\nSpringfield, IL 62701\r\nUnited States')).toEqual(want);
		expect(parseAddress('123 Main St, Springfield, il. 62701')).toEqual(want);
	});

	it('handles a second street line and units', () => {
		expect(parseAddress('500 Oak Ave\nApt 12B\nBoston, MA 02134-1234')).toEqual(
			us('500 Oak Ave', 'Apt 12B', 'Boston', 'MA', '02134-1234')
		);
		expect(parseAddress('500 Oak Ave Apt 12B, Boston, MA 02134')).toEqual(
			us('500 Oak Ave', 'Apt 12B', 'Boston', 'MA', '02134')
		);
		expect(parseAddress('500 Oak Ave #3, Boston, MA 02134')).toEqual(
			us('500 Oak Ave', '#3', 'Boston', 'MA', '02134')
		);
		expect(parseAddress('PO Box 55, Austin, TX 78701')).toEqual(
			us('PO Box 55', '', 'Austin', 'TX', '78701')
		);
	});

	it('handles multi-word cities and states', () => {
		expect(parseAddress('9 Elm Rd, Salt Lake City UT 84101')).toEqual(
			us('9 Elm Rd', '', 'Salt Lake City', 'UT', '84101')
		);
		expect(parseAddress('9 Elm Rd, New York, New York 10001')).toEqual(
			us('9 Elm Rd', '', 'New York', 'NY', '10001')
		);
		expect(parseAddress('9 Elm Rd\nCharleston\nWest Virginia 25301')).toEqual(
			us('9 Elm Rd', '', 'Charleston', 'WV', '25301')
		);
	});

	it('splits a one-line address with no commas at the street type', () => {
		expect(parseAddress('123 Main St Springfield IL 62701')).toEqual(
			us('123 Main St', '', 'Springfield', 'IL', '62701')
		);
		expect(parseAddress('42 Maple Avenue Apt 2 Grand Rapids MI 49503')).toEqual(
			us('42 Maple Avenue', 'Apt 2', 'Grand Rapids', 'MI', '49503')
		);
	});

	it('handles Canada', () => {
		expect(parseAddress('10 King St W\nToronto ON M5V 2T6\nCanada')).toEqual({
			address1: '10 King St W',
			address2: '',
			city: 'Toronto',
			state: 'ON',
			zip: 'M5V 2T6',
			country: 'Canada'
		});
		expect(parseAddress('10 King St W, Toronto, Ontario m5v2t6')?.zip).toBe('M5V 2T6');
	});

	it('handles romanised Japanese addresses', () => {
		expect(parseAddress('1-2-3 Jingumae\nShibuya-ku, Tokyo 150-0001\nJapan')).toEqual({
			address1: '1-2-3 Jingumae',
			address2: '',
			city: 'Shibuya-ku',
			state: 'Tokyo',
			zip: '150-0001',
			country: 'Japan'
		});
		expect(
			parseAddress('Sunny Mansion 301, 4-5-6 Kitahama, Chuo-ku, Osaka-fu 541-0041, Japan')
		).toEqual({
			address1: 'Sunny Mansion 301',
			address2: '4-5-6 Kitahama',
			city: 'Chuo-ku',
			state: 'Osaka-fu',
			zip: '541-0041',
			country: 'Japan'
		});
		expect(parseAddress('2-1 Minatomirai, Nishi-ku, Yokohama-shi, Kanagawa 220-0012')).toEqual({
			address1: '2-1 Minatomirai',
			address2: 'Nishi-ku',
			city: 'Yokohama-shi',
			state: 'Kanagawa',
			zip: '220-0012',
			country: 'Japan'
		});
		expect(parseAddress('〒150-0001 1-2-3 Jingumae, Shibuya-ku, Tokyo, JAPAN')).toMatchObject({
			address1: '1-2-3 Jingumae',
			city: 'Shibuya-ku',
			state: 'Tokyo',
			zip: '150-0001'
		});
	});

	it('handles Japanese script', () => {
		expect(parseAddress('〒150-0001\n東京都渋谷区神宮前1-2-3 サニービル101')).toEqual({
			address1: '神宮前1-2-3',
			address2: 'サニービル101',
			city: '渋谷区',
			state: '東京都',
			zip: '150-0001',
			country: 'Japan'
		});
		expect(parseAddress('〒220-0012 神奈川県横浜市西区みなとみらい2-1')).toMatchObject({
			state: '神奈川県',
			city: '横浜市西区',
			address1: 'みなとみらい2-1'
		});
	});

	it('handles other countries when the country is given', () => {
		expect(parseAddress('10 Downing Street\nLondon\nSW1A 2AA\nUnited Kingdom')).toEqual({
			address1: '10 Downing Street',
			address2: '',
			city: 'London',
			state: '',
			zip: 'SW1A 2AA',
			country: 'United Kingdom'
		});
		expect(parseAddress('12 Rue de Rivoli, 75001 Paris, France')).toMatchObject({
			address1: '12 Rue de Rivoli',
			city: 'Paris',
			zip: '75001',
			country: 'France'
		});
		expect(parseAddress('1 George St, Sydney NSW 2000, Australia')).toMatchObject({
			city: 'Sydney',
			state: 'NSW',
			zip: '2000',
			country: 'Australia'
		});
		expect(parseAddress('Hauptstraße 5, 10115 BERLIN, Germany')).toMatchObject({
			city: 'Berlin',
			zip: '10115'
		});
	});
});
