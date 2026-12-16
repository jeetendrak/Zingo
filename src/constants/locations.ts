export interface PuneAreaOption {
  id: string;
  label: string;
  addressText: string;
  city: string;
  pincode: string;
  lat: number;
  lng: number;
}

export const PUNE_DEFAULT_PINCODE = '411021';

export const PUNE_QUICK_LOCATIONS: PuneAreaOption[] = [
  {
    id: 'pashan',
    label: 'Pashan',
    addressText: 'Pashan-Sus Road, Pashan, Pune',
    city: 'Pune',
    pincode: '411021',
    lat: 18.5362,
    lng: 73.7927,
  },
  {
    id: 'sus_gaon',
    label: 'Sus Gaon',
    addressText: 'Sus Gaon Main Road, Near Sus Khind, Pune',
    city: 'Pune',
    pincode: '411021',
    lat: 18.5468,
    lng: 73.7604,
  },
  {
    id: 'sutarwadi',
    label: 'Sutarwadi',
    addressText: 'Sutarwadi Chowk, Pashan-Sus Road, Pune',
    city: 'Pune',
    pincode: '411021',
    lat: 18.5458,
    lng: 73.7845,
  },
  {
    id: 'baner_pashan_link',
    label: 'Baner Pashan Link Road',
    addressText: 'Baner Pashan Link Road, Baner-Pashan, Pune',
    city: 'Pune',
    pincode: '411021',
    lat: 18.5503,
    lng: 73.7942,
  },
];

export const DEFAULT_PUNE_LOCATION = {
  label: PUNE_QUICK_LOCATIONS[0].label,
  addressText: PUNE_QUICK_LOCATIONS[0].addressText,
  city: PUNE_QUICK_LOCATIONS[0].city,
  pincode: PUNE_QUICK_LOCATIONS[0].pincode,
  lat: PUNE_QUICK_LOCATIONS[0].lat,
  lng: PUNE_QUICK_LOCATIONS[0].lng,
};
