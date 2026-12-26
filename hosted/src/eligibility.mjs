// API supported countries and territories, checked 2026-12-26 UTC.
// Source in hosted/README.md. Preserve official order and names for review.
// 208 entries, 207 unqualified codes. Do not infer eligibility for other territories.
const regions = new Set([
  'AL', // Albania
  'DZ', // Algeria
  'AF', // Afghanistan
  'AX', // Aland Islands
  'AD', // Andorra
  'AO', // Angola
  'AG', // Antigua and Barbuda
  'AR', // Argentina
  'AM', // Armenia
  'AW', // Aruba
  'AU', // Australia
  'AT', // Austria
  'AZ', // Azerbaijan
  'BS', // Bahamas
  'BH', // Bahrain
  'BD', // Bangladesh
  'BB', // Barbados
  'BE', // Belgium
  'BZ', // Belize
  'BM', // Bermuda
  'BJ', // Benin
  'BT', // Bhutan
  'BO', // Bolivia
  'BA', // Bosnia and Herzegovina
  'BW', // Botswana
  'BR', // Brazil
  'BN', // Brunei
  'BG', // Bulgaria
  'BF', // Burkina Faso
  'BI', // Burundi
  'CV', // Cabo Verde
  'KH', // Cambodia
  'CM', // Cameroon
  'CA', // Canada
  'KY', // Cayman Islands
  'CF', // Central African Republic
  'TD', // Chad
  'CL', // Chile
  'CO', // Colombia
  'KM', // Comoros
  'CG', // Congo (Brazzaville)
  'CD', // Congo (DRC)
  'CR', // Costa Rica
  'CI', // Côte d’Ivoire
  'HR', // Croatia
  'CY', // Cyprus
  'CZ', // Czechia (Czech Republic)
  'DK', // Denmark
  'DJ', // Djibouti
  'DM', // Dominica
  'DO', // Dominican Republic
  'EC', // Ecuador
  'EG', // Egypt
  'SV', // El Salvador
  'GQ', // Equatorial Guinea
  'ER', // Eritrea
  'EE', // Estonia
  'SZ', // Eswatini (Swaziland)
  'ET', // Ethiopia
  'FO', // Faroe Islands
  'FJ', // Fiji
  'FI', // Finland
  'FR', // France
  'GF', // French Guiana
  'PF', // French Polynesia
  'TF', // French Southern Territories
  'GA', // Gabon
  'GM', // Gambia
  'GE', // Georgia
  'DE', // Germany
  'GH', // Ghana
  'GR', // Greece
  'GD', // Grenada
  'GL', // Greenland
  'GT', // Guatemala
  'GP', // Guadeloupe
  'GN', // Guinea
  'GW', // Guinea-Bissau
  'GY', // Guyana
  'HT', // Haiti
  'VA', // Holy See (Vatican City)
  'HN', // Honduras
  'HU', // Hungary
  'IS', // Iceland
  'IN', // India
  'ID', // Indonesia
  'IQ', // Iraq
  'IE', // Ireland
  'IL', // Israel
  'IT', // Italy
  'JM', // Jamaica
  'JP', // Japan
  'JO', // Jordan
  'KZ', // Kazakhstan
  'KE', // Kenya
  'KI', // Kiribati
  'KW', // Kuwait
  'KG', // Kyrgyzstan
  'LA', // Laos
  'LV', // Latvia
  'LB', // Lebanon
  'LS', // Lesotho
  'LR', // Liberia
  'LY', // Libya
  'LI', // Liechtenstein
  'LT', // Lithuania
  'LU', // Luxembourg
  'MG', // Madagascar
  'MW', // Malawi
  'MY', // Malaysia
  'MV', // Maldives
  'ML', // Mali
  'MT', // Malta
  'MH', // Marshall Islands
  'MQ', // Martinique
  'MR', // Mauritania
  'MU', // Mauritius
  'YT', // Mayotte
  'MX', // Mexico
  'FM', // Micronesia
  'MD', // Moldova
  'MC', // Monaco
  'MN', // Mongolia
  'ME', // Montenegro
  'MA', // Morocco
  'MZ', // Mozambique
  'MM', // Myanmar
  'NA', // Namibia
  'NR', // Nauru
  'NP', // Nepal
  'NL', // Netherlands
  'NC', // New Caledonia
  'NZ', // New Zealand
  'NI', // Nicaragua
  'NE', // Niger
  'NG', // Nigeria
  'MK', // North Macedonia
  'NO', // Norway
  'OM', // Oman
  'PK', // Pakistan
  'PW', // Palau
  'PS', // Palestine
  'PA', // Panama
  'PG', // Papua New Guinea
  'PY', // Paraguay
  'PE', // Peru
  'PH', // Philippines
  'PL', // Poland
  'PT', // Portugal
  'QA', // Qatar
  'RE', // Réunion
  'RO', // Romania
  'RW', // Rwanda
  'BL', // Saint Barthelemy
  'SH', // Saint Helena
  'KN', // Saint Kitts and Nevis
  'LC', // Saint Lucia
  'MF', // Saint Martin (French part)
  'PM', // Saint Pierre and Miquelon
  'VC', // Saint Vincent and the Grenadines
  'WS', // Samoa
  'SM', // San Marino
  'ST', // Sao Tome and Principe
  'SA', // Saudi Arabia
  'SN', // Senegal
  'RS', // Serbia
  'SC', // Seychelles
  'SL', // Sierra Leone
  'SG', // Singapore
  'SK', // Slovakia
  'SI', // Slovenia
  'SB', // Solomon Islands
  'SO', // Somalia
  'ZA', // South Africa
  'KR', // South Korea
  'SS', // South Sudan
  'ES', // Spain
  'LK', // Sri Lanka
  'SR', // Suriname
  'SE', // Sweden
  'CH', // Switzerland
  'SD', // Sudan
  'SJ', // Svalbard and Jan Mayen
  'TW', // Taiwan
  'TJ', // Tajikistan
  'TZ', // Tanzania
  'TH', // Thailand
  'TL', // Timor-Leste (East Timor)
  'TG', // Togo
  'TO', // Tonga
  'TT', // Trinidad and Tobago
  'TN', // Tunisia
  'TR', // Turkey
  'TM', // Turkmenistan
  'TV', // Tuvalu
  'UG', // Uganda
  // UA — Ukraine (with certain exceptions). Country alone cannot resolve them.
  'AE', // United Arab Emirates
  'GB', // United Kingdom
  'US', // United States of America
  'UY', // Uruguay
  'UZ', // Uzbekistan
  'VU', // Vanuatu
  'VN', // Vietnam
  'WF', // Wallis and Futuna
  'YE', // Yemen
  'ZM', // Zambia
  'ZW', // Zimbabwe
])

// Only the incoming Worker request's trusted metadata, never a header, cookie,
// user profile, account claim, test setting, or a previous eligibility result.
export function eligibility(request) {
  return { ds: true, gpt: regions.has(request.cf?.country), google: false }
}
