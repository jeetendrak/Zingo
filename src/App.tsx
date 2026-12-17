import React from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { OfflineIndicator } from './components/common/OfflineIndicator';
import { AuthScreen } from './components/common/AuthScreen';
import { ProtectedRoute } from './components/common/ProtectedRoute';
import { AuthProvider } from './contexts/AuthContext';
import { CartProvider } from './contexts/CartContext';
import { NotificationProvider } from './contexts/NotificationContext';
import { ToastProvider } from './contexts/ToastContext';
import { AlertsCenterPage, NotificationDrawer } from './components/common/NotificationCenter';
import { PortalLandingPage } from './pages/PortalLandingPage';

// Customer Portal
import { CustomerLayout } from './layouts/CustomerLayout';
import { CustomerHomePage } from './pages/customer/CustomerHomePage';
import {
  CustomerCategoriesPage,
  CustomerLocationPage,
  CustomerNearbyShopsPage,
  CustomerProductDetailsPage,
  CustomerProductListingPage,
  CustomerSearchPage,
  CustomerShopDetailsPage,
} from './pages/customer/CustomerCatalogPages';
import {
  CustomerAddressManagementPage,
  CustomerCartPage,
  CustomerCheckoutPage,
  CustomerOrderConfirmationPage,
} from './pages/customer/CustomerCartCheckoutPages';
import {
  CustomerActiveTrackingPage,
  CustomerNotificationsPage,
  CustomerOrderDetailsPage,
  CustomerOrderHistoryPage,
  CustomerProfilePage,
  CustomerReviewsPage,
} from './pages/customer/CustomerOrderProfilePages';

// Merchant Portal
import { useMerchantPortal } from './hooks/useMerchantPortal';
import { MerchantLayout } from './layouts/MerchantLayout';
import {
  MerchantCataloguePage,
  MerchantDashboardPage,
  MerchantProductFormPage,
  MerchantStoreProfilePage,
} from './pages/merchant/MerchantPages';
import {
  MerchantAnalyticsPage,
  MerchantOrderDetailsPage,
  MerchantOrdersPage,
  MerchantSettingsPage,
  MerchantSubscriptionPage,
} from './pages/merchant/MerchantOrderAnalyticsPages';

// Delivery Partner Portal
import { useDeliveryPortal } from './hooks/useDeliveryPortal';
import { DeliveryLayout } from './layouts/DeliveryLayout';
import {
  DeliveryActivePage,
  DeliveryDashboardPage,
  DeliveryEarningsHistoryPage,
  DeliveryProfilePage,
  DeliveryRequestsPage,
} from './pages/delivery/DeliveryPages';

// Admin Portal
import { useAdminPortal } from './hooks/useAdminPortal';
import { AdminLayout } from './layouts/AdminLayout';
import {
  AdminAnalyticsPage,
  AdminAuditLogsPage,
  AdminOrdersPage,
  AdminOverviewPage,
} from './pages/admin/AdminOverviewOrdersPages';
import {
  AdminCategoriesPage,
  AdminCustomersPage,
  AdminMerchantsPage,
  AdminPartnersPage,
  AdminProductsInventoryPage,
  AdminShopsPage,
} from './pages/admin/AdminDirectoryCatalogPages';
import {
  AdminCouponsPage,
  AdminPlatformConfigPage,
  AdminServiceAreasPage,
} from './pages/admin/AdminConfigPages';
import {
  AdminCategoryRequestsPage,
  AdminDemoManagementPage,
  AdminPaymentSettingsPage,
  AdminSettlementsPage,
} from './pages/admin/AdminEnhancementPages';

const CustomerPortalRoutes: React.FC = () => (
  <CustomerLayout>
    <Routes>
      <Route index element={<CustomerHomePage />} />
      <Route path="location" element={<CustomerLocationPage />} />
      <Route path="shops" element={<CustomerNearbyShopsPage />} />
      <Route path="shops/:shopId" element={<CustomerShopDetailsPage />} />
      <Route path="categories" element={<CustomerCategoriesPage />} />
      <Route path="categories/:categoryId" element={<CustomerProductListingPage />} />
      <Route path="products/:productId" element={<CustomerProductDetailsPage />} />
      <Route path="search" element={<CustomerSearchPage />} />
      <Route path="cart" element={<CustomerCartPage />} />
      <Route
        path="checkout"
        element={
          <ProtectedRoute portalTitle="Customer Sign In" portalSubtitle="Sign in to confirm your COD order and delivery address.">
            <CustomerCheckoutPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="addresses"
        element={
          <ProtectedRoute portalTitle="Manage Addresses" portalSubtitle="Sign in to save and manage delivery addresses.">
            <CustomerAddressManagementPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="orders/confirmed/:orderId"
        element={
          <ProtectedRoute>
            <CustomerOrderConfirmationPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="orders/:orderId/confirmation"
        element={
          <ProtectedRoute>
            <CustomerOrderConfirmationPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="orders"
        element={
          <ProtectedRoute portalTitle="Your ZINGO Orders" portalSubtitle="Sign in to view live order tracking and past receipts.">
            <CustomerOrderHistoryPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="orders/:orderId/track"
        element={
          <ProtectedRoute>
            <CustomerActiveTrackingPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="orders/:orderId"
        element={
          <ProtectedRoute>
            <CustomerOrderDetailsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="reviews"
        element={
          <ProtectedRoute>
            <CustomerReviewsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="notifications"
        element={
          <ProtectedRoute>
            <CustomerNotificationsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="profile"
        element={
          <ProtectedRoute portalTitle="ZINGO Account" portalSubtitle="Sign in to manage your profile and saved addresses.">
            <CustomerProfilePage />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to="/customer" replace />} />
    </Routes>
  </CustomerLayout>
);

const MerchantPortalRoutes: React.FC<{ basePath?: '/merchant' | '/store' }> = ({
  basePath = '/merchant',
}) => {
  const {
    merchant,
    shops,
    activeShop,
    selectedShopId,
    setSelectedShopId,
    products,
    orders,
    categories,
    authorizedCategories,
    categoryRequests,
    subscriptions,
    platformSettings,
    isSubscriptionExpired,
    trialDaysRemaining,
    loading,
  } = useMerchantPortal();

  return (
    <MerchantLayout
      merchant={merchant}
      activeShop={activeShop}
      shops={shops}
      selectedShopId={selectedShopId}
      onSelectShop={setSelectedShopId}
      orders={orders}
      isSubscriptionExpired={isSubscriptionExpired}
      trialDaysRemaining={trialDaysRemaining}
    >
      <Routes>
        <Route
          index
          element={
            <MerchantDashboardPage
              merchant={merchant}
              shop={activeShop}
              products={products}
              orders={orders}
              subscriptions={subscriptions}
              platformSettings={platformSettings}
              isSubscriptionExpired={isSubscriptionExpired}
              trialDaysRemaining={trialDaysRemaining}
              loading={loading}
            />
          }
        />
        <Route
          path="store"
          element={<MerchantStoreProfilePage shop={activeShop} orders={orders} />}
        />
        <Route
          path="products"
          element={
            <MerchantCataloguePage
              shop={activeShop}
              products={products}
              categories={authorizedCategories}
            />
          }
        />
        <Route
          path="products/new"
          element={
            <MerchantProductFormPage
              merchant={merchant}
              shop={activeShop}
              products={products}
              categories={authorizedCategories}
              allCategories={categories}
              categoryRequests={categoryRequests}
              isSubscriptionExpired={isSubscriptionExpired}
            />
          }
        />
        <Route
          path="products/:productId/edit"
          element={
            <MerchantProductFormPage
              merchant={merchant}
              shop={activeShop}
              products={products}
              categories={authorizedCategories}
              allCategories={categories}
              categoryRequests={categoryRequests}
              isSubscriptionExpired={isSubscriptionExpired}
            />
          }
        />
        <Route path="orders" element={<MerchantOrdersPage orders={orders} />} />
        <Route
          path="orders/:orderId"
          element={
            <MerchantOrderDetailsPage
              orders={orders}
              shop={activeShop}
              isSubscriptionExpired={isSubscriptionExpired}
            />
          }
        />
        <Route
          path="analytics"
          element={<MerchantAnalyticsPage orders={orders} products={products} />}
        />
        <Route
          path="subscription"
          element={
            <MerchantSubscriptionPage
              merchant={merchant}
              shop={activeShop}
              orders={orders}
              subscriptions={subscriptions}
              platformSettings={platformSettings}
              isSubscriptionExpired={isSubscriptionExpired}
              trialDaysRemaining={trialDaysRemaining}
            />
          }
        />
        <Route path="alerts" element={<AlertsCenterPage portal="merchant" />} />
        <Route path="settings" element={<MerchantSettingsPage merchant={merchant} />} />
        <Route path="*" element={<Navigate to={basePath} replace />} />
      </Routes>
    </MerchantLayout>
  );
};

const DeliveryPortalRoutes: React.FC = () => {
  const {
    partner,
    readyOrders,
    completedAssignments,
    activeOrder,
    activeAssignment,
    settings,
    loading,
  } = useDeliveryPortal();

  return (
    <DeliveryLayout partner={partner} readyCount={readyOrders.length} activeOrder={activeOrder}>
      <Routes>
        <Route
          index
          element={
            <DeliveryDashboardPage
              partner={partner}
              readyOrders={readyOrders}
              activeOrder={activeOrder}
              completedAssignments={completedAssignments}
              settings={settings}
              loading={loading}
            />
          }
        />
        <Route
          path="requests"
          element={
            <DeliveryRequestsPage
              partner={partner}
              readyOrders={readyOrders}
              activeOrder={activeOrder}
              settings={settings}
            />
          }
        />
        <Route
          path="active"
          element={
            <DeliveryActivePage
              partner={partner}
              activeOrder={activeOrder}
              activeAssignment={activeAssignment}
            />
          }
        />
        <Route
          path="earnings"
          element={<DeliveryEarningsHistoryPage completedAssignments={completedAssignments} />}
        />
        <Route path="profile" element={<DeliveryProfilePage partner={partner} />} />
        <Route path="*" element={<Navigate to="/delivery" replace />} />
      </Routes>
    </DeliveryLayout>
  );
};

const AdminPortalRoutes: React.FC = () => {
  const {
    orders,
    users,
    merchants,
    partners,
    shops,
    categories,
    categoryRequests,
    products,
    coupons,
    serviceAreas,
    merchantSubscriptions,
    financialLedger,
    auditLogs,
    settings,
    loading,
  } = useAdminPortal();

  const pendingCatReq = categoryRequests.filter((r) => r.status === 'pending').length;
  const pendingSubCount = merchantSubscriptions.filter(
    (s) => s.status === 'pending_verification'
  ).length;

  return (
    <AdminLayout
      pendingCategoryRequests={pendingCatReq}
      pendingSubscriptionCount={pendingSubCount}
    >
      <Routes>
        <Route
          index
          element={
            <AdminOverviewPage
              orders={orders}
              users={users}
              merchants={merchants}
              partners={partners}
              shops={shops}
              settings={settings}
              loading={loading}
            />
          }
        />
        <Route
          path="orders"
          element={<AdminOrdersPage orders={orders} partners={partners} settings={settings} />}
        />
        <Route path="customers" element={<AdminCustomersPage users={users} />} />
        <Route
          path="merchants"
          element={
            <AdminMerchantsPage
              merchants={merchants}
              shops={shops}
              subscriptions={merchantSubscriptions}
              settings={settings}
            />
          }
        />
        <Route path="partners" element={<AdminPartnersPage partners={partners} />} />
        <Route
          path="shops"
          element={<AdminShopsPage shops={shops} serviceAreas={serviceAreas} />}
        />
        <Route
          path="categories"
          element={<AdminCategoriesPage categories={categories} merchants={merchants} />}
        />
        <Route
          path="category-requests"
          element={
            <AdminCategoryRequestsPage
              requests={categoryRequests}
              categories={categories}
              merchants={merchants}
            />
          }
        />
        <Route
          path="products"
          element={
            <AdminProductsInventoryPage
              products={products}
              shops={shops}
              categories={categories}
              mode="products"
            />
          }
        />
        <Route
          path="inventory"
          element={
            <AdminProductsInventoryPage
              products={products}
              shops={shops}
              categories={categories}
              mode="inventory"
            />
          }
        />
        <Route
          path="payments"
          element={<AdminPaymentSettingsPage settings={settings} />}
        />
        <Route
          path="settlements"
          element={<AdminSettlementsPage ledger={financialLedger} />}
        />
        <Route path="coupons" element={<AdminCouponsPage coupons={coupons} />} />
        <Route path="service-areas" element={<AdminServiceAreasPage serviceAreas={serviceAreas} />} />
        <Route
          path="delivery-settings"
          element={<AdminPlatformConfigPage settings={settings} section="delivery" />}
        />
        <Route
          path="commissions"
          element={<AdminPlatformConfigPage settings={settings} section="commissions" />}
        />
        <Route path="analytics" element={<AdminAnalyticsPage orders={orders} settings={settings} />} />
        <Route path="alerts" element={<AlertsCenterPage portal="admin" />} />
        <Route
          path="demo-data"
          element={
            <AdminDemoManagementPage
              shops={shops}
              merchants={merchants}
              partners={partners}
              products={products}
              orders={orders}
            />
          }
        />
        <Route path="audit-logs" element={<AdminAuditLogsPage auditLogs={auditLogs} />} />
        <Route
          path="settings"
          element={<AdminPlatformConfigPage settings={settings} section="general" />}
        />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Routes>
    </AdminLayout>
  );
};

const NotFoundPage: React.FC = () => (
  <div className="flex min-h-screen flex-col items-center justify-center bg-[#F8F9F5] p-6 text-center">
    <h1 className="font-display text-4xl font-extrabold text-[#172019]">404</h1>
    <p className="mt-2 text-sm text-neutral-600">That ZINGO route could not be found.</p>
    <div className="mt-6 flex gap-3">
      <Link to="/" className="rounded-xl bg-[#FFD600] px-5 py-2.5 text-xs font-bold text-[#172019]">
        Portal Home
      </Link>
      <Link to="/customer" className="rounded-xl bg-[#16A34A] px-5 py-2.5 text-xs font-bold text-white">
        Customer Store
      </Link>
    </div>
  </div>
);

const RouteErrorBoundary: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  return (
    <ErrorBoundary resetKey={`${location.pathname}${location.search}${location.key}`}>
      {children}
    </ErrorBoundary>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <CartProvider>
            <BrowserRouter>
              <NotificationProvider>
                <OfflineIndicator />
                <NotificationDrawer />
                <RouteErrorBoundary>
                  <Routes>
                    <Route path="/" element={<PortalLandingPage />} />
                    <Route
                      path="/login"
                      element={
                        <AuthScreen
                          redirectOnAuth
                          portalTitle="Sign In to ZINGO"
                          portalSubtitle="Sign in with your verified Google or email account to continue to your portal."
                        />
                      }
                    />
                    <Route path="/customer/*" element={<CustomerPortalRoutes />} />
                    <Route
                      path="/merchant/*"
                      element={
                        <ProtectedRoute
                          portalTitle="ZINGO Merchant Portal"
                          portalSubtitle="Sign in with a verified account to register or manage your dark store."
                        >
                          <MerchantPortalRoutes basePath="/merchant" />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/store/*"
                      element={
                        <ProtectedRoute
                          portalTitle="ZINGO Store Partner Portal"
                          portalSubtitle="Sign in with a verified account to register or manage your store."
                        >
                          <MerchantPortalRoutes basePath="/store" />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/delivery/*"
                      element={
                        <ProtectedRoute
                          portalTitle="ZINGO Delivery Partner App"
                          portalSubtitle="Sign in with a verified account to accept pickups and verify 4-digit delivery OTPs."
                        >
                          <DeliveryPortalRoutes />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/admin/*"
                      element={
                        <ProtectedRoute
                          requiredRole="super_admin"
                          portalTitle="ZINGO Admin Control Room"
                          portalSubtitle="Restricted to verified Super Admin accounts."
                        >
                          <AdminPortalRoutes />
                        </ProtectedRoute>
                      }
                    />
                    <Route path="*" element={<NotFoundPage />} />
                  </Routes>
                </RouteErrorBoundary>
              </NotificationProvider>
            </BrowserRouter>
          </CartProvider>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
