// Badge colour per operator (`company` of an Adif row) and display name per Adif product code (ADR-0024 decision 14). White text on each is at least 4.5:1.
const OPERATOR_COLOUR = { Renfe: '#5B064B', Iryo: '#E20613', Ouigo: '#E50A70' };
const NAMES = { AVE: 'AVE', AVLO: 'Avlo', AVANT: 'Avant', EUROMED: 'Euromed', ICITY: 'Intercity', REG: 'Regional', IRYO: 'Iryo', OUIGO: 'Ouigo' };

export const adifBadge = ({ product, company }) => ({ text: NAMES[product] ?? product, colour: OPERATOR_COLOUR[company] });
