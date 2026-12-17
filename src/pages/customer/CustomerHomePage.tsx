import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Apple,
  ArrowRight,
  Clock,
  Coffee,
  Cookie,
  Croissant,
  CupSoda,
  Flame,
  Heart,
  Home,
  MapPin,
  Milk,
  Package,
  Soup,
  Sparkles,
  Star,
  Store,
  Wheat,
} from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useCart } from '../../contexts/CartContext';
import { useToast } from '../../contexts/ToastContext';
import { useCustomerCatalog } from '../../hooks/useCustomerCatalog';
import { seedDemoEcosystem } from '../../services/seedService';
import { estimateDeliveryMins, formatCurrency, haversineDistanceKm } from '../../utils/geo';
import { filterServiceableShopsAndProducts } from '../../utils/locationFilter';
import { ProductCard } from '../../components/customer/ProductCard';
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/common/StateViews';
import type { Order } from '../../types';

const CATEGORY_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  Apple,
  Milk,
  Croissant,
  Cookie,
  CupSoda,
  Soup,
  Wheat,
  Coffee,
  Flame,
  Heart,
  Sparkles,
  Home,
};

export const CustomerHomePage: React.FC = () => {
  const { user, profile, merchantProfile, isAdmin } = useAuth();
  const canAccessMerchantPortal =
    Boolean(merchantProfile) || profile?.role === 'merchant' || isAdmin;
  const { selectedLocation, recentlyViewedIds } = useCart();
  const { showToast } = useToast();
  const { shops, categories, products, coupons, serviceAreas, settings, loading, error, reload } =
    useCustomerCatalog();
  const [seeding, setSeeding] = useState(false);
  const [frequentIds, setFrequentIds] = useState<string[]>([]);
  const [historyShopIds, setHistoryShopIds] = useState<string[]>([]);
  const [recentOrders, setRecentOrders] = useState<Order[]>([]);

  useEffect(() => {
    if (!user || !user.emailVerified) {
      setFrequentIds([]);
      setHistoryShopIds([]);
      setRecentOrders([]);
      return;
    }
    let active = true;
    (async () => {
      try {
        const snap = await getDocs(
          query(
            collection(db, 'orders'),
            where('customerId', '==', user.uid),
            limit(20)
          )
        );
        if (!active) return;
        const ordersList = snap.docs
          .map((d) => d.data() as Order)
          .sort((a, b) => {
            const at = typeof a.createdAt === 'object' && a.createdAt && 'toMillis' in a.createdAt ? (a.createdAt as { toMillis: () => number }).toMillis() : 0;
            const bt = typeof b.createdAt === 'object' && b.createdAt && 'toMillis' in b.createdAt ? (b.createdAt as { toMillis: () => number }).toMillis() : 0;
            return bt - at;
          });
        setRecentOrders(ordersList);

        const counts = new Map<string, number>();
        const shopCounts = new Map<string, number>();
        for (const order of ordersList) {
          if (order.shopId) {
            shopCounts.set(order.shopId, (shopCounts.get(order.shopId) || 0) + 1);
          }
          for (const item of order.items || []) {
            counts.set(item.productId, (counts.get(item.productId) || 0) + item.quantity);
          }
        }
        setFrequentIds(
          Array.from(counts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 6)
            .map(([id]) => id)
        );
        setHistoryShopIds(
          Array.from(shopCounts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4)
            .map(([id]) => id)
        );
      } catch {
        // Ignore if no orders yet
      }
    })();
    return () => {
      active = false;
    };
  }, [user]);

  const { eligibleShops: nearbyShops, eligibleProducts, eligibleShopMap: shopMap } = useMemo(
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
    const activeCatIds = new Set(eligibleProducts.map((p) => p.categoryId));
    return categories.filter((c) => activeCatIds.has(c.categoryId));
  }, [categories, eligibleProducts]);

  const popularProducts = useMemo(
    () => eligibleProducts.filter((p) => p.isPopular).slice(0, 8),
    [eligibleProducts]
  );

  const bestSellers = useMemo(
    () => eligibleProducts.filter((p) => p.isBestSeller).slice(0, 8),
    [eligibleProducts]
  );

  const specialOffers = useMemo(
    () =>
      [...eligibleProducts]
        .filter((p) => p.mrp > p.sellingPrice)
        .sort((a, b) => (b.mrp - b.sellingPrice) / b.mrp - (a.mrp - a.sellingPrice) / a.mrp)
        .slice(0, 8),
    [eligibleProducts]
  );

  const recentlyViewed = useMemo(
    () =>
      recentlyViewedIds
        .map((id) => eligibleProducts.find((p) => p.productId === id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p))
        .slice(0, 6),
    [recentlyViewedIds, eligibleProducts]
  );

  const frequentlyOrdered = useMemo(
    () =>
      frequentIds
        .map((id) => eligibleProducts.find((p) => p.productId === id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p)),
    [frequentIds, eligibleProducts]
  );

  const historyRecommendedShops = useMemo(
    () =>
      historyShopIds
        .map((id) => nearbyShops.find((entry) => entry.shop.shopId === id))
        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry)),
    [historyShopIds, nearbyShops]
  );

  const handleSeedDemo = async () => {
    setSeeding(true);
    try {
      const res = await seedDemoEcosystem();
      showToast(
        'success',
        'Demo catalogue seeded',
        `Added ${res.counts.shops} stores, ${res.counts.categories} categories, and ${res.counts.products} products.`
      );
      await reload();
    } catch (err) {
      showToast('error', 'Seeding failed', err instanceof Error ? err.message : 'Unable to seed.');
    } finally {
      setSeeding(false);
    }
  };

  if (loading) {
    return <LoadingSkeleton rows={5} />;
  }

  if (error) {
    return <ErrorState message={error} onRetry={reload} />;
  }

  const topCoupon = coupons[0];

  return (
    <div className="space-y-8">
      {settings.announcementBanner && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#172019] px-4 py-2.5 text-xs font-medium text-white">
          <span className="truncate">{settings.announcementBanner}</span>
          <Link
            to="/customer/shops"
            className="shrink-0 font-bold text-[#FFD600] hover:underline whitespace-nowrap"
          >
            Browse Stores
          </Link>
        </div>
      )}

      {/* Promotional Hero Banner */}
      <section className="overflow-hidden rounded-3xl border border-black/8 bg-white shadow-xs">
        <div className="grid items-stretch lg:grid-cols-12">
          <div className="flex flex-col justify-between bg-[#FFD600] p-6 sm:p-8 lg:col-span-7">
            <div>
              <p className="text-xs font-bold tracking-wide text-[#172019]/80">
                Express Hyperlocal Delivery · {selectedLocation.label} ({selectedLocation.city})
              </p>
              <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-[#172019] sm:text-4xl [text-wrap:balance]">
                Fresh groceries and late-night essentials in 10 minutes.
              </h1>
              <p className="mt-3 max-w-lg text-sm leading-relaxed text-[#172019]/85">
                {topCoupon
                  ? `Use code ${topCoupon.code} at checkout (${topCoupon.description || 'Instant savings'}). Cash on Delivery available on every order.`
                  : 'Order directly from verified neighborhood dark stores with live rider tracking and 4-digit OTP handover.'}
              </p>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                to="/customer/shops"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#172019] px-5 py-2.5 text-xs font-bold text-white hover:bg-black"
              >
                Explore Nearby Stores
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/customer/search"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white/85 px-4 py-2.5 text-xs font-bold text-[#172019] hover:bg-white"
              >
                Search Catalogue
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5">
            <img
              src="/src/assets/images/zingo_branded_hero_1797391935013.jpg"
              alt="ZINGO 10-minute delivery bag and fresh groceries"
              className="h-56 w-full object-cover lg:h-full"
            />
          </div>
        </div>
      </section>

      {nearbyShops.length === 0 ? (
        <EmptyState
          title={`No serviceable stores in ${selectedLocation.label} (${selectedLocation.city})`}
          description={`Only verified stores open and delivering within ${selectedLocation.city} (${selectedLocation.pincode || 'your selected pin'}) are shown here. Change your delivery pin or seed the Pune demo ecosystem as Super Admin.`}
          action={
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Link
                to="/customer/location"
                className="rounded-xl bg-[#FFD600] px-5 py-2.5 text-sm font-bold text-[#172019]"
              >
                Change Delivery Location
              </Link>
              {isAdmin ? (
                <button
                  type="button"
                  disabled={seeding}
                  onClick={handleSeedDemo}
                  className="rounded-xl bg-[#16A34A] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#15803D] disabled:opacity-50"
                >
                  {seeding ? 'Seeding Pune Ecosystem...' : 'Seed Pune Demo Stores & Products'}
                </button>
              ) : canAccessMerchantPortal ? (
                <Link
                  to="/store"
                  className="rounded-xl bg-[#172019] px-5 py-2.5 text-sm font-semibold text-white"
                >
                  Open Merchant Store
                </Link>
              ) : null}
            </div>
          }
        />
      ) : (
        <>
          {/* Quick Recent & Active Orders Bar */}
          {recentOrders.length > 0 && (
            <section className="rounded-2xl border border-black/8 bg-white p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-sm font-extrabold text-[#172019]">
                  Your Recent &amp; Active Orders
                </h2>
                <Link to="/customer/orders" className="text-xs font-bold text-[#16A34A] hover:underline">
                  View all orders ({recentOrders.length})
                </Link>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-3">
                {recentOrders.slice(0, 3).map((ord) => {
                  const isActive = !['delivered', 'rejected', 'cancelled'].includes(ord.orderStatus);
                  return (
                    <Link
                      key={ord.orderId}
                      to={isActive ? `/customer/orders/${ord.orderId}/track` : `/customer/orders/${ord.orderId}`}
                      className="flex items-center justify-between gap-2 rounded-xl border border-black/8 bg-[#F8F9F5] p-3 text-xs hover:border-[#16A34A]/50"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-bold text-[#172019]">{ord.shopName}</p>
                        <p className="truncate text-[11px] text-neutral-500 capitalize">
                          #{ord.orderId.slice(-6).toUpperCase()} · {ord.orderStatus.replace(/_/g, ' ')}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono font-bold text-[#16A34A]">
                        {isActive ? 'Track' : formatCurrency(ord.total)}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}
          {/* Shop Categories */}
          <section>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-[#172019]">Shop by Category</h2>
              <Link
                to="/customer/categories"
                className="text-xs font-bold text-[#16A34A] hover:underline"
              >
                View all
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
              {visibleCategories.slice(0, 12).map((cat) => {
                const IconComp = (cat.iconName && CATEGORY_ICONS[cat.iconName]) || Package;
                return (
                  <Link
                    key={cat.categoryId}
                    to={`/customer/categories/${cat.categoryId}`}
                    className="flex flex-col items-center rounded-2xl border border-black/8 bg-white p-3.5 text-center transition-transform hover:-translate-y-0.5 hover:border-[#16A34A]/40"
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#F8F9F5] text-[#16A34A]">
                      <IconComp className="h-5 w-5" />
                    </span>
                    <span className="mt-2.5 line-clamp-2 text-xs font-semibold text-[#172019]">
                      {cat.name}
                    </span>
                  </Link>
                );
              })}
            </div>
          </section>

          {/* Nearby Stores */}
          <section>
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="font-display text-xl font-bold text-[#172019]">Nearby Dark Stores</h2>
                <p className="text-xs text-neutral-500">
                  Nearest stores ranked first from {selectedLocation.label} ({nearbyShops.length} open)
                </p>
              </div>
              <Link to="/customer/shops" className="text-xs font-bold text-[#16A34A] hover:underline">
                See map &amp; all {nearbyShops.length} stores
              </Link>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {nearbyShops.slice(0, 4).map(({ shop, distanceKm }) => {
                const eta = estimateDeliveryMins(distanceKm, shop.prepTimeMins);
                return (
                  <Link
                    key={shop.shopId}
                    to={`/customer/shops/${shop.shopId}`}
                    className="group overflow-hidden rounded-2xl border border-black/8 bg-white transition-transform hover:-translate-y-0.5 hover:shadow-sm"
                  >
                    <div className="relative h-36 bg-[#EAECE4]">
                      {shop.imageUrl ? (
                        <img
                          src={shop.imageUrl}
                          alt={shop.name}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-neutral-400">
                          <Store className="h-8 w-8" />
                        </div>
                      )}
                      {!shop.isOpen && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/55 text-xs font-bold text-white">
                          Currently Closed
                        </div>
                      )}
                    </div>
                    <div className="p-4">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-neutral-500">
                        <span className="inline-flex items-center gap-1 text-[#16A34A]">
                          <Clock className="h-3.5 w-3.5" />
                          {eta} mins
                        </span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <MapPin className="h-3 w-3" />
                          {distanceKm.toFixed(1)} km
                        </span>
                      </div>
                      <h3 className="mt-1.5 truncate font-display text-base font-bold text-[#172019] group-hover:text-[#16A34A]">
                        {shop.name}
                      </h3>
                      <p className="mt-0.5 truncate text-xs text-neutral-500">{shop.address}</p>
                      <div className="mt-2.5 flex items-center gap-2 text-xs text-neutral-600">
                        <span className="inline-flex items-center gap-1 font-semibold text-[#172019]">
                          <Star className="h-3.5 w-3.5 fill-[#FFD600] text-[#FFD600]" />
                          {(shop.rating ?? 4.7).toFixed(1)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{shop.area}</span>
                        {shop.isDemo && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-neutral-400">Demo</span>
                          </>
                        )}
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>

          {/* Personalized Order-History Store & Item Recommendations */}
          {(historyRecommendedShops.length > 0 || frequentlyOrdered.length > 0) && (
            <section className="space-y-4">
              <div>
                <h2 className="font-display text-xl font-bold text-[#172019]">
                  Based on Your Order History
                </h2>
                <p className="text-xs text-neutral-500">
                  Stores and everyday essentials you have ordered before
                </p>
              </div>

              {historyRecommendedShops.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {historyRecommendedShops.map(({ shop, distanceKm }) => (
                    <Link
                      key={shop.shopId}
                      to={`/customer/shops/${shop.shopId}`}
                      className="flex items-center gap-3 rounded-2xl border border-[#16A34A]/25 bg-white p-3.5 hover:border-[#16A34A]"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#16A34A]/10 text-[#16A34A]">
                        <Store className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-display text-sm font-bold text-[#172019]">
                          {shop.name}
                        </p>
                        <p className="truncate text-[11px] text-neutral-500">
                          {shop.area} · {distanceKm.toFixed(1)} km · {estimateDeliveryMins(distanceKm, shop.prepTimeMins)} mins
                        </p>
                      </div>
                    </Link>
                  ))}
                </div>
              )}

              {frequentlyOrdered.length > 0 && (
                <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
                  {frequentlyOrdered.map((prod) => (
                    <ProductCard key={prod.productId} product={prod} shop={shopMap.get(prod.shopId)} />
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Popular Products */}
          {popularProducts.length > 0 && (
            <section>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-display text-xl font-bold text-[#172019]">Popular Right Now</h2>
                <Link to="/customer/products" className="text-xs font-bold text-[#16A34A] hover:underline">
                  All products
                </Link>
              </div>
              <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4">
                {popularProducts.map((prod) => (
                  <ProductCard key={prod.productId} product={prod} shop={shopMap.get(prod.shopId)} />
                ))}
              </div>
            </section>
          )}

          {/* Best Sellers */}
          {bestSellers.length > 0 && (
            <section>
              <h2 className="mb-4 font-display text-xl font-bold text-[#172019]">Best Sellers</h2>
              <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4">
                {bestSellers.map((prod) => (
                  <ProductCard key={prod.productId} product={prod} shop={shopMap.get(prod.shopId)} />
                ))}
              </div>
            </section>
          )}

          {/* Special Offers */}
          {specialOffers.length > 0 && (
            <section>
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="font-display text-xl font-bold text-[#172019]">Special Offers</h2>
                  <p className="text-xs text-neutral-500">
                    Free delivery on orders {formatCurrency(settings.freeDeliveryThreshold)}+
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4">
                {specialOffers.map((prod) => (
                  <ProductCard key={prod.productId} product={prod} shop={shopMap.get(prod.shopId)} />
                ))}
              </div>
            </section>
          )}

          {/* Recently Viewed */}
          {recentlyViewed.length > 0 && (
            <section>
              <h2 className="mb-4 font-display text-xl font-bold text-[#172019]">Recently Viewed</h2>
              <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
                {recentlyViewed.map((prod) => (
                  <ProductCard key={prod.productId} product={prod} shop={shopMap.get(prod.shopId)} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};
