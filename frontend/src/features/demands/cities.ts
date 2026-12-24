import citiesByRegion from './citiesByRegion.json'
import type { DemandFormInput } from './demandSchema'

// Madagascar Administrative Divisions Dataset, Open Admin Data, CC BY 4.0.
// https://github.com/open-admin-data/madagascar-administrative-divisions
// https://creativecommons.org/licenses/by/4.0/
// Noms extraits et regroupés selon les régions IOLTY, avec les villes du référentiel ML.
// Adaptations : Ivato (loi 2008-036), Vatovavy et Fitovinany (loi 2021-012).
type Region = DemandFormInput['region']
export function citiesIn(region: Region) {
  return region ? citiesByRegion[region] : null
}

export function cityForRegion(city: string, region: Region) {
  const options = citiesIn(region)
  return !options || options.includes(city) ? city : ''
}
