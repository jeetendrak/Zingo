import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Crosshair,
  MapPin,
  Minus,
  Plus,
  Search as SearchIcon,
  Star,
  Store,
} from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useCart } from '../../contexts/CartContext';
import { useToast } from '../../contexts/ToastContext';
import { useCustomerCatalog } from '../../hooks/useCustomerCatalog';
import {
  estimateDeliveryMins,
  formatCurrency,
  formatDateTime,
  haversineDistanceKm,
  isWithinServiceAreas,
} from '../../utils/geo';
import {
  filterServiceableShopsAndProducts,
  isShopServiceableForLocation,
} from '../../utils/locationFilter';
import {
  findAlternativeMerchantProducts,
  type AlternativeProductMatch,
} from '../../utils/multiMerchant';
import { formatProductPack } from '../../utils/productUnits';
import { reverseGeocodeCoords } from '../../utils/locationSearch';
import { LeafletMap } from '../../components/common/LeafletMap';
import { LocationSearchBox } from '../../components/common/LocationSearchBox';
import { ProductImage } from '../../components/common/ProductImage';
import { AlternativeOffersSection } from '../../components/customer/AlternativeOffersSection';
import { ProductCard } from '../../components/customer/ProductCard';
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/common/StateViews';
import { PUNE_DEFAULT_PINCODE, PUNE_QUICK_LOCATIONS } from '../../constants/locations';
import type { Product, Review } from '../../types';

export const CustomerLocationPage: React.FC = () => {
  const { selectedLocation, setSelectedLocation } = useCart();
  const { serviceAreas } = useCustomerCatalog();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [label, setLabel] = useState(selectedLocation.label);
  const [addressText, setAddressText] = useState(selectedLocation.addressText);
  const [city, setCity] = useState(selectedLocation.city);
  const [pincode, setPincode] = useState(selectedLocation.pincode || PUNE_DEFAULT_PINCODE);
  const [lat, setLat] = useState(selectedLocation.lat);
  const [lng, setLng] = useState(selectedLocation.lng);
  const [detecting, setDetecting] = useState(false);

  const areaCheck = useMemo(
    () => isWithinServiceAreas(lat, lng, serviceAreas),
    [lat, lng, serviceAreas]
  );

  const handleUseBrowserGPS = () => {
    if (!navigator.geolocation) {
      showToast('error', 'Geolocation unavailable', 'Search your PIN/address or tap on the map instead.');
      return;
    }
    setDetecting(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const nextLat = Math.round(pos.coords.latitude * 100000) / 100000;
        const nextLng = Math.round(pos.coords.longitude * 100000) / 100000;
        setLat(nextLat);
        setLng(nextLng);
        try {
          const resolved = await reverseGeocodeCoords(nextLat, nextLng);
          setLabel(resolved.area || 'Current Location');
          setAddressText(resolved.street || resolved.displayName);
          setCity(resolved.city || 'Pune');
          if (resolved.pincode) setPincode(resolved.pincode);
        } catch {
          setLabel('Current Location');
          setAddressText(`GPS Pin (${nextLat.toFixed(4)}, ${nextLng.toFixed(4)})`);
        } finally {
          setDetecting(false);
          showToast('success', 'Location detected', 'Map pin and locality updated.');
        }
      },
      () => {
        setDetecting(false);
        showToast('error', 'Location permission denied', 'Type your PIN/area or tap anywhere on the map.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleSaveLocation = (e: React.FormEvent) => {
    e.preventDefault();
    setSelectedLocation({
      label: label.trim() || 'Delivery Pin',
      addressText: addressText.trim() || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
      city: city.trim() || 'Pune',
      pincode: pincode.trim() || PUNE_DEFAULT_PINCODE,
      lat,
      lng,
    });
    showToast('success', 'Delivery location saved', label || addressText);
    navigate('/customer');
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#172019]">Select Delivery Location</h1>
          <p className="text-sm text-neutral-600">
            Detect GPS, tap the OpenStreetMap pin, or enter your delivery neighborhood manually.
          </p>
        </div>
        <button
          type="button"
          onClick={handleUseBrowserGPS}
          disabled={detecting}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#FFD600] px-4 py-2 text-xs font-bold text-[#172019] hover:bg-[#f2cb00] disabled:opacity-50 whitespace-nowrap"
        >
          <Crosshair className="h-4 w-4" />
          {detecting ? 'Detecting...' : 'Use Current GPS'}
        </button>
      </div>

      <div className="rounded-2xl border border-black/8 bg-white p-4 space-y-2">
        <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">
          Search by PIN Code or Address (Auto-Pins Map)
        </p>
        <LocationSearchBox
          onSelect={(loc) => {
            setLabel(loc.area || loc.street);
            setAddressText(loc.street || loc.displayName);
            setCity(loc.city || 'Pune');
            if (loc.pincode) setPincode(loc.pincode);
            setLat(loc.lat);
            setLng(loc.lng);
            showToast('success', 'Pinned on map', `${loc.area} (${loc.pincode || loc.city})`);
          }}
        />
      </div>

      <div className="rounded-2xl border border-black/8 bg-white p-4">
        <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">
          Popular Pune Delivery Hubs (411021)
        </p>
        <div className="mt-2.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {PUNE_QUICK_LOCATIONS.map((area) => {
            const active = label.toLowerCase() === area.label.toLowerCase();
            return (
              <button
                key={area.id}
                type="button"
                onClick={() => {
                  setLabel(area.label);
                  setAddressText(area.addressText);
                  setCity(area.city);
                  setPincode(area.pincode || PUNE_DEFAULT_PINCODE);
                  setLat(area.lat);
                  setLng(area.lng);
                }}
                className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                  active
                    ? 'border-[#16A34A] bg-[#16A34A]/10 text-[#172019]'
                    : 'border-black/10 bg-[#F8F9F5] text-[#172019] hover:border-[#16A34A]/50'
                }`}
              >
                <p className="text-xs font-bold">{area.label}</p>
                <p className="truncate text-[11px] text-neutral-500">{area.addressText}</p>
              </button>
            );
          })}
        </div>
      </div>

      <LeafletMap
        center={[lat, lng]}
        zoom={13}
        markers={[{ id: 'selected', lat, lng, label: label || 'Selected Pin', color: 'green' }]}
        circles={serviceAreas
          .filter((a) => a.isActive)
          .map((a) => ({ lat: a.centerLat, lng: a.centerLng, radiusMeters: a.radiusKm * 1000 }))}
        onPickLocation={async (newLat, newLng) => {
          setLat(newLat);
          setLng(newLng);
          try {
            const resolved = await reverseGeocodeCoords(newLat, newLng);
            setLabel(resolved.area);
            setAddressText(resolved.street || resolved.displayName);
            setCity(resolved.city);
            if (resolved.pincode) setPincode(resolved.pincode);
          } catch {
            // Keep existing address text
          }
        }}
        heightClass="h-80"
      />

      <div
        className={`rounded-2xl border px-4 py-3 text-xs font-medium ${
          areaCheck.serviceable
            ? 'border-[#16A34A]/30 bg-[#16A34A]/8 text-[#172019]'
            : 'border-amber-300 bg-amber-50 text-amber-900'
        }`}
      >
        {areaCheck.serviceable
          ? `Serviceable zone${areaCheck.matchedArea ? `: ${areaCheck.matchedArea.name}` : ' verified'} — express 10-minute delivery available.`
          : 'Selected coordinates fall outside active service zones. You can still save the pin or choose a point inside the green radius.'}
      </div>

      <form onSubmit={handleSaveLocation} className="space-y-4 rounded-2xl border border-black/8 bg-white p-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#172019]">Area / Label</label>
            <input
              type="text"
              required
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Home, Pashan"
              className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm focus:border-[#16A34A] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#172019]">City</label>
            <input
              type="text"
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm focus:border-[#16A34A] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#172019]">PIN Code</label>
            <input
              type="text"
              required
              value={pincode}
              onChange={(e) => setPincode(e.target.value)}
              placeholder="411021"
              className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 font-mono text-sm focus:border-[#16A34A] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-[#172019]">Full Street / Landmark</label>
          <input
            type="text"
            required
            value={addressText}
            onChange={(e) => setAddressText(e.target.value)}
            className="w-full rounded-xl border border-black/12 px-3.5 py-2.5 text-sm focus:border-[#16A34A] focus:outline-none"
          />
        </div>

        <details className="text-xs text-neutral-500">
          <summary className="cursor-pointer font-semibold hover:text-[#172019]">
            Fine-tune map coordinates (optional)
          </summary>
          <div className="mt-3 grid grid-cols-2 gap-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-neutral-500">Latitude</label>
              <input
                type="number"
                step="0.00001"
                value={lat}
                onChange={(e) => setLat(Number(e.target.value))}
                className="w-full rounded-xl border border-black/12 px-3.5 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-neutral-500">Longitude</label>
              <input
                type="number"
                step="0.00001"
                value={lng}
                onChange={(e) => setLng(Number(e.target.value))}
                className="w-full rounded-xl border border-black/12 px-3.5 py-2 font-mono text-xs"
              />
            </div>
          </div>
        </details>

        <div className="flex items-center justify-between pt-2">
          <Link to="/customer/addresses" className="text-xs font-semibold text-[#16A34A] hover:underline">
            Manage saved addresses
          </Link>
          <button
            type="submit"
            className="min-h-[44px] rounded-xl bg-[#16A34A] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#15803D]"
          >
            Confirm Location
          </button>
        </div>
      </form>
    </div>
  );
};

export const CustomerNearbyShopsPage: React.FC = () => {
  const { selectedLocation } = useCart();
  const { shops, products, serviceAreas, loading, error, reload } = useCustomerCatalog();

  const { eligibleShops: sortedShops } = useMemo(
    () =>
      filterServiceableShopsAndProducts({
        shops,
        products,
        selectedLocation,
        serviceAreas,
      }),
    [shops, products, selectedLocation, serviceAreas]
  );

  if (loading) return <LoadingSkeleton rows={4} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#172019]">Nearby ZINGO Stores</h1>
          <p className="text-sm text-neutral-600">
            Showing {sortedShops.length} serviceable stores in {selectedLocation.city} near {selectedLocation.label}
          </p>
        </div>
        <Link
          to="/customer/location"
          className="rounded-xl border border-black/10 bg-white px-4 py-2 text-xs font-semibold text-[#172019] hover:bg-neutral-50"
        >
          Change Pin
        </Link>
      </div>

      {sortedShops.length === 0 ? (
        <EmptyState
          title={`No serviceable stores near ${selectedLocation.label}`}
          description={`Only approved, open stores with active subscriptions delivering to ${selectedLocation.city} are displayed.`}
          action={
            <Link to="/customer/location" className="rounded-xl bg-[#FFD600] px-4 py-2 text-xs font-bold text-[#172019]">
              Change Delivery Location
            </Link>
          }
        />
      ) : (
        <>
          <LeafletMap
            center={[selectedLocation.lat, selectedLocation.lng]}
            zoom={12}
            markers={[
              { id: 'me', lat: selectedLocation.lat, lng: selectedLocation.lng, label: 'You', color: 'yellow' },
              ...sortedShops.map(({ shop }) => ({
                id: shop.shopId,
                lat: shop.lat,
                lng: shop.lng,
                label: shop.name,
                color: 'green' as const,
              })),
            ]}
            heightClass="h-64"
          />

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {sortedShops.map(({ shop, distanceKm }) => (
              <Link
                key={shop.shopId}
                to={`/customer/shops/${shop.shopId}`}
                className="flex gap-4 rounded-2xl border border-black/8 bg-white p-4 transition-shadow hover:shadow-sm"
              >
                <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-[#EAECE4]">
                  {shop.imageUrl ? (
                    <img src={shop.imageUrl} alt={shop.name} className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full items-center justify-center text-neutral-400">
                      <Store className="h-6 w-6" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <span className={shop.isOpen ? 'text-[#16A34A]' : 'text-red-600'}>
                      {shop.isOpen ? 'Open now' : 'Closed'}
                    </span>
                    <span className="text-neutral-400">·</span>
                    <span className="text-neutral-600 tabular-nums">
                      {estimateDeliveryMins(distanceKm, shop.prepTimeMins)} mins
                    </span>
                  </div>
                  <h2 className="mt-1 truncate font-display text-base font-bold text-[#172019]">
                    {shop.name}
                  </h2>
                  <p className="mt-0.5 line-clamp-1 text-xs text-neutral-500">{shop.address}</p>
                  <div className="mt-2 flex items-center gap-2 text-xs text-neutral-600 tabular-nums">
                    <span className="inline-flex items-center gap-1 font-semibold text-[#172019]">
                      <Star className="h-3.5 w-3.5 fill-[#FFD600] text-[#FFD600]" />
                      {(shop.rating ?? 4.7).toFixed(1)}
                    </span>
                    <span>·</span>
                    <span>{distanceKm.toFixed(1)} km away</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export const CustomerShopDetailsPage: React.FC = () => {
  const { shopId } = useParams<{ shopId: string }>();
  const {
    merchantGroups,
    selectedLocation,
    addToCart,
    openSeparateOrderPrompt,
    isSuggestionDismissed,
  } = useCart();
  const { shops, categories, products, serviceAreas, loading, error, reload } = useCustomerCatalog();
  const { showToast } = useToast();
  const [selectedCat, setSelectedCat] = useState<string>('all');
  const [storeSearch, setStoreSearch] = useState('');
  const [debouncedStoreSearch, setDebouncedStoreSearch] = useState('');
  const [lastAutoPromptKey, setLastAutoPromptKey] = useState('');
  const [reviews, setReviews] = useState<Review[]>([]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedStoreSearch(storeSearch.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [storeSearch]);

  useEffect(() => {
    if (!shopId) return;
    getDocs(
      query(collection(db, 'reviews'), where('shopId', '==', shopId), limit(20))
    )
      .then((snap) =>
        setReviews(
          snap.docs
            .map((d) => d.data() as Review)
            .sort((a, b) => {
              const at = typeof a.createdAt === 'object' && a.createdAt && 'toMillis' in a.createdAt ? (a.createdAt as { toMillis: () => number }).toMillis() : 0;
              const bt = typeof b.createdAt === 'object' && b.createdAt && 'toMillis' in b.createdAt ? (b.createdAt as { toMillis: () => number }).toMillis() : 0;
              return bt - at;
            })
        )
      )
      .catch(() => setReviews([]));
  }, [shopId]);

  const shop = useMemo(() => shops.find((s) => s.shopId === shopId), [shops, shopId]);
  const shopProducts = useMemo(
    () => (shop ? products.filter((p) => p.shopId === shop.shopId) : []),
    [products, shop]
  );

  const filteredProducts = useMemo(() => {
    const catList =
      selectedCat === 'all' ? shopProducts : shopProducts.filter((p) => p.categoryId === selectedCat);
    const term = debouncedStoreSearch.toLowerCase();
    if (!term) return catList;
    return catList.filter((p) => {
      const hay = [
        p.name.toLowerCase(),
        p.categoryName?.toLowerCase() || '',
        p.description?.toLowerCase() || '',
        ...(p.searchKeywords || []).map((k) => k.toLowerCase()),
      ].join(' ');
      return hay.includes(term);
    });
  }, [shopProducts, selectedCat, debouncedStoreSearch]);

  const hasInStockShopMatch = filteredProducts.some((p) => p.isAvailable && p.stockQuantity > 0);
  const outOfStockShopMatches = filteredProducts.filter((p) => !p.isAvailable || p.stockQuantity <= 0);

  const nearbyAlternatives = useMemo(() => {
    if (!shop) return [];
    if (debouncedStoreSearch.length >= 2 && !hasInStockShopMatch) {
      return findAlternativeMerchantProducts({
        queryOrProduct: debouncedStoreSearch,
        excludedShopId: shop.shopId,
        shops,
        products,
        selectedLocation,
        serviceAreas,
        limitResults: 6,
      });
    }
    if (outOfStockShopMatches.length > 0 && debouncedStoreSearch.length >= 2) {
      return findAlternativeMerchantProducts({
        queryOrProduct: outOfStockShopMatches[0],
        excludedShopId: shop.shopId,
        shops,
        products,
        selectedLocation,
        serviceAreas,
        limitResults: 6,
      });
    }
    return [];
  }, [
    shop,
    debouncedStoreSearch,
    hasInStockShopMatch,
    outOfStockShopMatches,
    shops,
    products,
    selectedLocation,
    serviceAreas,
  ]);

  useEffect(() => {
    if (!shop || debouncedStoreSearch.length < 2 || hasInStockShopMatch || nearbyAlternatives.length === 0) {
      return;
    }
    const top = nearbyAlternatives[0];
    const promptKey = `${shop.shopId}::${debouncedStoreSearch.toLowerCase()}::${top.product.productId}`;
    if (lastAutoPromptKey === promptKey) return;
    if (isSuggestionDismissed(top.product.productId, top.shop.shopId)) return;

    setLastAutoPromptKey(promptKey);
    openSeparateOrderPrompt({
      reason: 'unavailable_alternative',
      existingShopNames: merchantGroups.map((g) => g.shopName),
      sourceShopName: shop.name,
      sourceProductName: outOfStockShopMatches[0]?.name || debouncedStoreSearch,
      newShop: top.shop,
      pendingProduct: top.product,
      matchLabel: top.matchLabel,
      etaMins: top.etaMins,
      distanceKm: top.distanceKm,
    });
  }, [
    shop,
    debouncedStoreSearch,
    hasInStockShopMatch,
    nearbyAlternatives,
    lastAutoPromptKey,
    isSuggestionDismissed,
    openSeparateOrderPrompt,
    merchantGroups,
    outOfStockShopMatches,
  ]);

  if (loading) return <LoadingSkeleton rows={4} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  if (!shop) {
    return (
      <EmptyState
        title="Store not found"
        description="This store may be offline or removed."
        action={
          <Link to="/customer/shops" className="rounded-xl bg-[#172019] px-4 py-2 text-xs font-semibold text-white">
            Browse Stores
          </Link>
        }
      />
    );
  }

  const serviceability = isShopServiceableForLocation(shop, selectedLocation, serviceAreas);
  if (!serviceability.serviceable) {
    return (
      <EmptyState
        title={`${shop.name} does not deliver to ${selectedLocation.label}`}
        description={serviceability.reason || 'This store is outside your selected delivery city or service radius.'}
        action={
          <div className="flex flex-wrap justify-center gap-3">
            <Link to="/customer/location" className="rounded-xl bg-[#FFD600] px-4 py-2 text-xs font-bold text-[#172019]">
              Switch Delivery Location
            </Link>
            <Link to="/customer/shops" className="rounded-xl bg-[#172019] px-4 py-2 text-xs font-semibold text-white">
              Browse Local Stores
            </Link>
          </div>
        }
      />
    );
  }

  const distKm = haversineDistanceKm(selectedLocation.lat, selectedLocation.lng, shop.lat, shop.lng);

  const handleFindProductAlternatives = (targetProduct: Product) => {
    const matches = findAlternativeMerchantProducts({
      queryOrProduct: targetProduct,
      excludedShopId: shop.shopId,
      shops,
      products,
      selectedLocation,
      serviceAreas,
      limitResults: 4,
    });
    if (matches.length === 0) {
      showToast('info', 'No nearby alternative', 'No other serviceable nearby store currently stocks this item.');
      return;
    }
    const top = matches[0];
    openSeparateOrderPrompt({
      reason: 'unavailable_alternative',
      existingShopNames: merchantGroups.map((g) => g.shopName),
      sourceShopName: shop.name,
      sourceProductName: targetProduct.name,
      newShop: top.shop,
      pendingProduct: top.product,
      matchLabel: top.matchLabel,
      etaMins: top.etaMins,
      distanceKm: top.distanceKm,
    });
  };

  const handleSelectAlternativeOffer = async (match: AlternativeProductMatch) => {
    const alreadyInGroup = merchantGroups.some((g) => g.shopId === match.shop.shopId);
    if (alreadyInGroup) {
      await addToCart(match.product, match.shop, { bypassPrompt: true });
      return;
    }
    openSeparateOrderPrompt({
      reason: 'unavailable_alternative',
      existingShopNames: merchantGroups.map((g) => g.shopName),
      sourceShopName: shop.name,
      sourceProductName: debouncedStoreSearch || match.product.name,
      newShop: match.shop,
      pendingProduct: match.product,
      matchLabel: match.matchLabel,
      etaMins: match.etaMins,
      distanceKm: match.distanceKm,
    });
  };

  return (
    <div className="space-y-6">
      <Link to="/customer/shops" className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-600 hover:text-[#172019]">
        <ArrowLeft className="h-3.5 w-3.5" />
        All Stores
      </Link>

      <div className="overflow-hidden rounded-3xl border border-black/8 bg-white">
        <div className="grid md:grid-cols-12">
          <div className="p-6 md:col-span-8">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-neutral-500">
              <span className={shop.isOpen ? 'text-[#16A34A]' : 'text-red-600'}>
                {shop.isOpen ? 'Open for Delivery' : 'Currently Closed'}
              </span>
              <span>·</span>
              <span>{shop.openTime} – {shop.closeTime}</span>
              <span>·</span>
              <span className="tabular-nums">{distKm.toFixed(1)} km away</span>
              <span>·</span>
              <span className="text-[#172019]">
                {shop.deliveryMode === 'store_self_delivery' ? 'Store Self Delivery' : 'ZINGO Partner Delivery'}
              </span>
            </div>
            <h1 className="mt-2 font-display text-2xl font-extrabold text-[#172019]">{shop.name}</h1>
            <p className="mt-1.5 text-sm text-neutral-600">{shop.description || shop.address}</p>
            <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-neutral-600">
              <span className="inline-flex items-center gap-1 font-bold text-[#172019]">
                <Star className="h-4 w-4 fill-[#FFD600] text-[#FFD600]" />
                {(shop.rating ?? 4.7).toFixed(1)} ({shop.reviewCount ?? reviews.length} ratings)
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-4 w-4 text-[#16A34A]" />
                {estimateDeliveryMins(distKm, shop.prepTimeMins)} mins estimated
              </span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-4 w-4 text-neutral-400" />
                {shop.address}
              </span>
            </div>
          </div>
          <div className="h-44 md:col-span-4 md:h-auto bg-[#EAECE4]">
            {shop.imageUrl && (
              <img src={shop.imageUrl} alt={shop.name} className="h-full w-full object-cover" />
            )}
          </div>
        </div>
      </div>

      <div className="relative max-w-lg">
        <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
        <input
          type="search"
          value={storeSearch}
          onChange={(e) => setStoreSearch(e.target.value)}
          placeholder={`Search inside ${shop.name} (if unavailable, nearby shops appear)...`}
          aria-label={`Search products in ${shop.name}`}
          className="w-full rounded-xl border border-black/10 bg-white py-2.5 pl-10 pr-4 text-sm text-[#172019] placeholder:text-neutral-400 focus:border-[#16A34A] focus:outline-none"
        />
      </div>

      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedCat('all')}
          className={`rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap ${
            selectedCat === 'all'
              ? 'bg-[#172019] text-white'
              : 'border border-black/10 bg-white text-neutral-700 hover:bg-neutral-50'
          }`}
        >
          All ({shopProducts.length})
        </button>
        {categories.map((c) => {
          const count = shopProducts.filter((p) => p.categoryId === c.categoryId).length;
          if (count === 0) return null;
          return (
            <button
              key={c.categoryId}
              type="button"
              onClick={() => setSelectedCat(c.categoryId)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap ${
                selectedCat === c.categoryId
                  ? 'bg-[#172019] text-white'
                  : 'border border-black/10 bg-white text-neutral-700 hover:bg-neutral-50'
              }`}
            >
              {c.name} ({count})
            </button>
          );
        })}
      </div>

      {filteredProducts.length === 0 ? (
        <EmptyState
          title={debouncedStoreSearch ? `"${debouncedStoreSearch}" is not available at ${shop.name}` : 'No matching products'}
          description={
            nearbyAlternatives.length > 0
              ? 'Good news! Other nearby serviceable shops have matching items available below.'
              : 'Try another keyword or category filter.'
          }
        />
      ) : (
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4">
          {filteredProducts.map((p) => (
            <ProductCard
              key={p.productId}
              product={p}
              shop={shop}
              onFindAlternatives={handleFindProductAlternatives}
            />
          ))}
        </div>
      )}

      <AlternativeOffersSection
        title="Available at another nearby shop!"
        subtitle={`"${debouncedStoreSearch}" is currently unavailable at ${shop.name}. Add from another nearby serviceable shop as a separate order:`}
        matches={nearbyAlternatives}
        onSelectMatch={handleSelectAlternativeOffer}
        activeCartShopIds={merchantGroups.map((g) => g.shopId)}
      />

      {reviews.length > 0 && (
        <section className="rounded-2xl border border-black/8 bg-white p-6">
          <h2 className="font-display text-lg font-bold text-[#172019]">Recent Customer Reviews</h2>
          <div className="mt-4 divide-y divide-black/6">
            {reviews.map((r) => (
              <div key={r.reviewId} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#172019]">{r.customerName}</span>
                  <span className="text-neutral-400">{formatDateTime(r.createdAt)}</span>
                </div>
                <div className="mt-1 flex items-center gap-1 text-xs font-semibold text-[#172019]">
                  <Star className="h-3.5 w-3.5 fill-[#FFD600] text-[#FFD600]" />
                  <span>{r.rating}/5</span>
                </div>
                {r.comment && <p className="mt-1 text-sm text-neutral-600">{r.comment}</p>}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

export const CustomerCategoriesPage: React.FC = () => {
  const { selectedLocation } = useCart();
  const { categories, products, shops, serviceAreas, loading, error, reload } = useCustomerCatalog();

  const { eligibleProducts } = useMemo(
    () =>
      filterServiceableShopsAndProducts({
        shops,
        products,
        selectedLocation,
        serviceAreas,
      }),
    [shops, products, selectedLocation, serviceAreas]
  );

  const visibleCategories = useMemo(() => {
    const activeIds = new Set(eligibleProducts.map((p) => p.categoryId));
    return categories.filter((c) => activeIds.has(c.categoryId));
  }, [categories, eligibleProducts]);

  if (loading) return <LoadingSkeleton rows={4} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#172019]">Product Categories</h1>
        <p className="text-xs text-neutral-500">
          Available across serviceable stores in {selectedLocation.label} ({selectedLocation.city})
        </p>
      </div>
      {visibleCategories.length === 0 ? (
        <EmptyState
          title="No categories available in your selected location"
          description="Try changing your delivery location to see categories from nearby stores."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleCategories.map((cat) => {
            const count = eligibleProducts.filter((p) => p.categoryId === cat.categoryId).length;
            return (
              <Link
                key={cat.categoryId}
                to={`/customer/categories/${cat.categoryId}`}
                className="flex items-center justify-between rounded-2xl border border-black/8 bg-white p-5 hover:border-[#16A34A]"
              >
                <div>
                  <h2 className="font-display text-base font-bold text-[#172019]">{cat.name}</h2>
                  <p className="mt-1 text-xs text-neutral-500">{cat.description || `${count} products available`}</p>
                </div>
                <span className="font-mono text-xs font-bold text-[#16A34A]">{count} items</span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const CustomerProductListingPage: React.FC = () => {
  const { categoryId } = useParams<{ categoryId?: string }>();
  const { selectedLocation } = useCart();
  const { categories, products, shops, serviceAreas, loading, error, reload } = useCustomerCatalog();
  const [sortBy, setSortBy] = useState<'default' | 'price_asc' | 'price_desc'>('default');
  const [pageSize, setPageSize] = useState(16);

  const { eligibleProducts, eligibleShopMap: shopMap } = useMemo(
    () =>
      filterServiceableShopsAndProducts({
        shops,
        products,
        selectedLocation,
        serviceAreas,
      }),
    [shops, products, selectedLocation, serviceAreas]
  );
  const activeCategory = categories.find((c) => c.categoryId === categoryId);

  const filtered = useMemo(() => {
    const base = categoryId ? eligibleProducts.filter((p) => p.categoryId === categoryId) : eligibleProducts;
    const copy = [...base];
    if (sortBy === 'price_asc') copy.sort((a, b) => a.sellingPrice - b.sellingPrice);
    if (sortBy === 'price_desc') copy.sort((a, b) => b.sellingPrice - a.sellingPrice);
    return copy;
  }, [eligibleProducts, categoryId, sortBy]);

  if (loading) return <LoadingSkeleton rows={4} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  const visible = filtered.slice(0, pageSize);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#172019]">
            {activeCategory ? activeCategory.name : 'All Products'}
          </h1>
          <p className="text-sm text-neutral-500">
            {filtered.length} products available near {selectedLocation.label}
          </p>
        </div>

        <select
          aria-label="Sort products"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          className="rounded-xl border border-black/12 bg-white px-3.5 py-2 text-xs font-semibold text-[#172019]"
        >
          <option value="default">Featured</option>
          <option value="price_asc">Price: Low to High</option>
          <option value="price_desc">Price: High to Low</option>
        </select>
      </div>

      {visible.length === 0 ? (
        <EmptyState title="No products found" description="No serviceable local stores currently offer items here." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4">
            {visible.map((p) => (
              <ProductCard key={p.productId} product={p} shop={shopMap.get(p.shopId)} />
            ))}
          </div>
          {visible.length < filtered.length && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setPageSize((s) => s + 16)}
                className="rounded-xl border border-black/12 bg-white px-6 py-2.5 text-xs font-bold text-[#172019] hover:bg-neutral-50"
              >
                Load More Products ({filtered.length - visible.length} remaining)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export const CustomerProductDetailsPage: React.FC = () => {
  const { productId } = useParams<{ productId: string }>();
  const { products, shops, serviceAreas, loading, error, reload } = useCustomerCatalog();
  const {
    cart,
    merchantGroups,
    selectedLocation,
    addToCart,
    updateQuantity,
    markProductViewed,
    openSeparateOrderPrompt,
  } = useCart();

  useEffect(() => {
    if (productId) markProductViewed(productId);
  }, [productId, markProductViewed]);

  const product = products.find((p) => p.productId === productId);
  const shop = product ? shops.find((s) => s.shopId === product.shopId) : undefined;
  const serviceability = shop
    ? isShopServiceableForLocation(shop, selectedLocation, serviceAreas)
    : { serviceable: false, reason: 'Store unavailable.' };

  const isUnavailableHere =
    Boolean(product) &&
    (!serviceability.serviceable || !product?.isAvailable || product.stockQuantity <= 0);

  const nearbyAlternatives = useMemo(() => {
    if (!product || !isUnavailableHere) return [];
    return findAlternativeMerchantProducts({
      queryOrProduct: product,
      excludedShopId: product.shopId,
      shops,
      products,
      selectedLocation,
      serviceAreas,
      limitResults: 6,
    });
  }, [product, isUnavailableHere, shops, products, selectedLocation, serviceAreas]);

  if (loading) return <LoadingSkeleton rows={3} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  if (!product) {
    return (
      <EmptyState
        title="Product not found"
        description="This item may have been removed by the store."
        action={
          <Link to="/customer/products" className="rounded-xl bg-[#172019] px-4 py-2 text-xs font-semibold text-white">
            Browse Products
          </Link>
        }
      />
    );
  }

  const cartItem = cart.items.find((i) => i.productId === product.productId);
  const qtyInCart = cartItem?.quantity || 0;
  const discountPct =
    product.mrp > product.sellingPrice
      ? Math.round(((product.mrp - product.sellingPrice) / product.mrp) * 100)
      : 0;

  const handleSelectAlternativeOffer = async (match: AlternativeProductMatch) => {
    const alreadyInGroup = merchantGroups.some((g) => g.shopId === match.shop.shopId);
    if (alreadyInGroup) {
      await addToCart(match.product, match.shop, { bypassPrompt: true });
      return;
    }
    openSeparateOrderPrompt({
      reason: 'unavailable_alternative',
      existingShopNames: merchantGroups.map((g) => g.shopName),
      sourceShopName: shop?.name || 'selected store',
      sourceProductName: product.name,
      newShop: match.shop,
      pendingProduct: match.product,
      matchLabel: match.matchLabel,
      etaMins: match.etaMins,
      distanceKm: match.distanceKm,
    });
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link to="/customer/products" className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-600 hover:text-[#172019]">
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Products
      </Link>

      {!serviceability.serviceable && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-medium text-amber-900">
          {serviceability.reason || `Not serviceable in ${selectedLocation.label} (${selectedLocation.city}).`}{' '}
          <Link to="/customer/location" className="font-bold underline">
            Change location
          </Link>
        </div>
      )}

      <div className="grid gap-6 rounded-3xl border border-black/8 bg-white p-6 md:grid-cols-12">
        <div className="overflow-hidden rounded-2xl bg-[#F8F9F5] md:col-span-6">
          <ProductImage src={product.imageUrl} alt={product.name} className="aspect-[4/3] w-full" />
        </div>

        <div className="flex flex-col justify-between md:col-span-6">
          <div>
            <p className="text-xs font-semibold text-[#16A34A]">
              {product.categoryName || 'Grocery'} · {formatProductPack(product)}
            </p>
            <h1 className="mt-2 font-display text-2xl font-extrabold text-[#172019]">{product.name}</h1>
            <p className="mt-3 text-sm leading-relaxed text-neutral-600">
              {product.description || 'Freshly packed and dispatched from our nearby partner dark store.'}
            </p>

            {shop && (
              <Link
                to={`/customer/shops/${shop.shopId}`}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#F8F9F5] px-3.5 py-2 text-xs font-semibold text-[#172019] hover:bg-[#EAECE4]"
              >
                <Store className="h-4 w-4 text-[#16A34A]" />
                <span>Sold by {shop.name}</span>
              </Link>
            )}
          </div>

          <div className="mt-6 border-t border-black/8 pt-5">
            <div className="flex items-baseline gap-3">
              <span className="font-mono text-2xl font-bold text-[#172019] tabular-nums">
                {formatCurrency(product.sellingPrice)}
              </span>
              {product.mrp > product.sellingPrice && (
                <>
                  <span className="font-mono text-sm text-neutral-400 line-through tabular-nums">
                    {formatCurrency(product.mrp)}
                  </span>
                  <span className="text-xs font-bold text-[#16A34A]">{discountPct}% OFF</span>
                </>
              )}
            </div>
            <p className="mt-1 text-xs text-neutral-500">
              {product.stockQuantity > 0
                ? `${product.stockQuantity} units in stock · Instant 10-min dispatch`
                : 'Currently out of stock'}
            </p>

            <div className="mt-5 flex items-center gap-3">
              {qtyInCart > 0 ? (
                <div className="inline-flex h-12 items-center rounded-xl bg-[#16A34A] text-white">
                  <button
                    type="button"
                    onClick={() => updateQuantity(product.productId, qtyInCart - 1, shop?.shopId)}
                    className="flex h-12 w-12 items-center justify-center rounded-l-xl hover:bg-[#15803D]"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="px-4 font-mono text-sm font-bold tabular-nums">{qtyInCart}</span>
                  <button
                    type="button"
                    onClick={() => shop && addToCart(product, shop)}
                    className="flex h-12 w-12 items-center justify-center rounded-r-xl hover:bg-[#15803D]"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={!shop || !serviceability.serviceable || !product.isAvailable || product.stockQuantity <= 0}
                  onClick={() => shop && serviceability.serviceable && addToCart(product, shop)}
                  className="min-h-[48px] flex-1 rounded-xl bg-[#16A34A] px-6 py-3 text-sm font-bold text-white hover:bg-[#15803D] disabled:opacity-40"
                >
                  {serviceability.serviceable ? 'Add to Cart' : 'Unavailable in Area'}
                </button>
              )}

              <Link
                to="/customer/cart"
                className="inline-flex min-h-[48px] items-center rounded-xl border border-black/12 px-5 py-3 text-sm font-semibold text-[#172019] hover:bg-neutral-50"
              >
                View Cart
              </Link>
            </div>
          </div>
        </div>
      </div>

      {isUnavailableHere && (
        <AlternativeOffersSection
          title="Product available at another nearby shop!"
          subtitle={`Currently unavailable from ${shop?.name || 'this store'}. You can order a matching product as a separate order:`}
          matches={nearbyAlternatives}
          onSelectMatch={handleSelectAlternativeOffer}
          activeCartShopIds={merchantGroups.map((g) => g.shopId)}
        />
      )}
    </div>
  );
};

export const CustomerSearchPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = searchParams.get('q') || '';
  const [term, setTerm] = useState(initialQuery);
  const [debounced, setDebounced] = useState(initialQuery.trim().toLowerCase());
  const [selectedShopIds, setSelectedShopIds] = useState<string[]>([]);
  const { merchantGroups, selectedLocation } = useCart();
  const { products, shops, serviceAreas, loading, error, reload } = useCustomerCatalog();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(term.trim().toLowerCase());
      if (term.trim()) {
        setSearchParams({ q: term.trim() }, { replace: true });
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [term, setSearchParams]);

  const { eligibleShops, eligibleProducts, eligibleShopMap: shopMap } = useMemo(
    () =>
      filterServiceableShopsAndProducts({
        shops,
        products,
        selectedLocation,
        serviceAreas,
      }),
    [shops, products, selectedLocation, serviceAreas]
  );

  const matchedResults = useMemo(() => {
    if (!debounced) return eligibleProducts;
    return eligibleProducts.filter((p) => {
      const shopName = shopMap.get(p.shopId)?.name.toLowerCase() || '';
      const haystack = [
        p.name.toLowerCase(),
        p.categoryName?.toLowerCase() || '',
        p.description?.toLowerCase() || '',
        shopName,
        ...(p.searchKeywords || []).map((k) => k.toLowerCase()),
      ].join(' ');
      return haystack.includes(debounced);
    });
  }, [debounced, eligibleProducts, shopMap]);

  // Top 5 nearby serviceable shops that carry matching items, ranked closest first
  const top5MatchingShops = useMemo(() => {
    const countByShop = new Map<string, number>();
    for (const p of matchedResults) {
      countByShop.set(p.shopId, (countByShop.get(p.shopId) || 0) + 1);
    }
    return eligibleShops
      .filter(({ shop }) => countByShop.has(shop.shopId))
      .slice(0, 5)
      .map(({ shop, distanceKm }) => ({
        shop,
        distanceKm,
        matchCount: countByShop.get(shop.shopId) || 0,
      }));
  }, [matchedResults, eligibleShops]);

  const results = useMemo(() => {
    const base =
      selectedShopIds.length > 0
        ? matchedResults.filter((p) => selectedShopIds.includes(p.shopId))
        : matchedResults;
    return debounced ? base : base.slice(0, 16);
  }, [matchedResults, selectedShopIds, debounced]);

  const activeCartShopIds = useMemo(
    () => new Set(merchantGroups.map((g) => g.shopId)),
    [merchantGroups]
  );
  const hasMatchInActiveCartShop = useMemo(
    () => results.some((p) => activeCartShopIds.has(p.shopId)),
    [results, activeCartShopIds]
  );

  const toggleShopCheckbox = (shopId: string) => {
    setSelectedShopIds((prev) =>
      prev.includes(shopId) ? prev.filter((id) => id !== shopId) : [...prev, shopId]
    );
  };

  if (loading) return <LoadingSkeleton rows={4} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#172019]">Search ZINGO Catalogue</h1>
        <div className="relative mt-3 max-w-xl">
          <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
          <input
            type="search"
            autoFocus
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Search milk, tomatoes, croissants, noodles..."
            className="w-full rounded-xl border border-black/12 bg-white py-3 pl-10 pr-4 text-sm text-[#172019] focus:border-[#16A34A] focus:outline-none"
          />
        </div>
      </div>

      {top5MatchingShops.length > 0 && (
        <section className="rounded-2xl border border-black/8 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-[#172019]">
              Available at Nearby Shops (Top {top5MatchingShops.length} closest — select to filter, separate bills per shop)
            </p>
            {selectedShopIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedShopIds([])}
                className="text-xs font-bold text-[#16A34A] hover:underline"
              >
                Show all shops
              </button>
            )}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {top5MatchingShops.map(({ shop, distanceKm, matchCount }) => {
              const checked = selectedShopIds.includes(shop.shopId);
              return (
                <label
                  key={shop.shopId}
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs transition-colors ${
                    checked
                      ? 'border-[#16A34A] bg-[#16A34A]/10 font-bold text-[#172019]'
                      : 'border-black/10 bg-[#F8F9F5] font-medium text-[#172019] hover:border-[#16A34A]/40'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleShopCheckbox(shop.shopId)}
                    className="h-3.5 w-3.5 accent-[#16A34A]"
                  />
                  <span>{shop.name}</span>
                  <span className="font-mono text-[11px] text-neutral-500">
                    {distanceKm.toFixed(1)} km · {matchCount}
                  </span>
                </label>
              );
            })}
          </div>
        </section>
      )}

      {debounced && merchantGroups.length > 0 && results.length > 0 && !hasMatchInActiveCartShop && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          <strong>"{term.trim()}"</strong> is not currently listed/in stock at{' '}
          <strong>{merchantGroups.map((g) => g.shopName).join(', ')}</strong>. Matching products
          from other nearby serviceable shops are shown below — adding one creates a separate order.
        </div>
      )}

      {results.length === 0 ? (
        <EmptyState
          title={`No matches${term ? ` for "${term}"` : ''}`}
          description="Try clearing shop checkboxes or searching for another product, category, or store name."
        />
      ) : (
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4">
          {results.map((p) => (
            <ProductCard key={p.productId} product={p} shop={shopMap.get(p.shopId)} />
          ))}
        </div>
      )}
    </div>
  );
};
