module.exports = {
  // Primary target: the new MPHC portal (user-facing case status page)
  mphcPortal: {
    base: process.env.MPHC_BASE_URL || 'https://mphc.gov.in',
    caseStatusPath: '/case-status',
    apiPrefix: '/php/hc/casestatus/',
  },
  // Alternative host used by the same portal software (some networks can reach it)
  mphcPortalAlt: {
    base: 'https://portal.mphc.gov.in',
  },
  // eCourts HC services backend (fallback data source)
  ecourts: {
    base: 'https://hcservices.ecourts.gov.in',
    root: '/ecourtindiaHC',
    stateCode: '7',
    distCode: '1',
    courtCode: '1',
    stateName: 'Madhya Pradesh',
  },
  server: {
    port: process.env.PORT || 4000,
    host: process.env.HOST || '0.0.0.0',
  },
};
