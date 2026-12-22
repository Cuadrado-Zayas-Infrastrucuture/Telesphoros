/** What a search of the whole patient list found. Said only after the server's 200 (spec 040 PS-10). */
export const searchedAll = (matches: number) => (matches === 0 ? 'Searched all patients: no match.' : `Searched all patients: ${matches} ${matches === 1 ? 'match' : 'matches'}.`);
export const SEARCHING_ALL = 'Searching all patients…';
