/** Metres as km with one decimal, a decimal comma outside English: "2.1" / "2,1" (#247, #248). */
export const formatKm = (metres, language) => { const km = (metres / 1000).toFixed(1); return language === 'en' ? km : km.replace('.', ','); };
