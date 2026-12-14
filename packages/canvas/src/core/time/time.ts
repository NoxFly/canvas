export class Time {
	static units = {
		// unit => milliseconds to unit
		nano: (ms: number): number => ms * 1000000,
		micro: (ms: number): number => ms * 1000,
		milli: (t: number, unit = 'milli') => {
			switch (unit) {
				case 'nano':
					return t / 1000000; // nano to ms
				case 'micro':
					return t / 1000; // micro to ms
				case 'seconds':
					return t * 1000; // seconds to ms
				case 'minutes':
					return t * 60000; // minutes to ms
				default:
					return t;
			}
		},
		seconds: (ms: number): number => ms / 1000,
		minutes: (ms: number): number => ms / 60000,
	};
	start: any;
	staticTime: boolean;

	/**
	 * Creates a timer since its instanciation.
	 *
	 * If a parameter is given, the timer will starts from the given time.
	 *
	 * The default time's unity is milliseconds if nothing's precised.
	 * @param {number} value initial time value (by default in milliseconds).
	 * @param {'nano'|'micro'|'milli'|'seconds'|'minutes'} unity unity of given time (by default milliseconds).
	 *
	 * It can be 'nano', 'micro', 'milli', 'seconds', 'minutes'
	 */
	constructor(startingTime = undefined, unity: 'nano' | 'micro' | 'milli' | 'seconds' | 'minutes' = 'milli') {
		if (typeof startingTime === 'undefined' || !Object.keys(Time.units).includes(unity)) {
			this.reset();
			this.staticTime = false;
		} else {
			this.start = Time.units.milli(startingTime, unity);
			this.staticTime = true;
		}
	}

	/**
	 * Returns the time elapsed as nanoseconds
	 * @return {number}
	 */
	asNanoseconds(): number {
		return Time.units.nano(this.asMilliseconds());
	}

	/**
	 * Returns the time elapsed as microseconds
	 * @return {number}
	 */
	asMicroseconds(): number {
		return Time.units.micro(this.asMilliseconds());
	}

	/**
	 * Returns the time elapsed as milliseconds
	 * @return {number}
	 */
	asMilliseconds(): number {
		return Time.units.milli(this.staticTime ? this.start : Date.now() - this.start);
	}

	/**
	 * Returns the time elapsed as seconds
	 * @return {number}
	 */
	asSeconds(): number {
		return Time.units.seconds(this.asMilliseconds());
	}

	/**
	 * Returns the time elapsed as minutes
	 * @return {number}
	 */
	asMinutes(): number {
		return Time.units.minutes(this.asMilliseconds());
	}

	/**
	 * Resets the start timestamp of the timer
	 * @returns {Time} - Returns itself
	 */
	reset(): Time {
		this.start = Date.now();
		return this;
	}
}
