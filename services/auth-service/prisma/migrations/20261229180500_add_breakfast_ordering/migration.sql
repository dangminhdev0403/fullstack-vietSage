-- AlterEnum
ALTER TYPE "FolioItemSourceType" ADD VALUE IF NOT EXISTS 'BREAKFAST_ORDER';

-- CreateEnum
CREATE TYPE "BreakfastCutoffMode" AS ENUM ('PREVIOUS_DAY', 'SAME_DAY');

-- CreateEnum
CREATE TYPE "BreakfastMenuCategoryType" AS ENUM ('COMBO', 'MAIN', 'DRINK', 'SIDE', 'DESSERT');

-- CreateEnum
CREATE TYPE "BreakfastDeliveryMode" AS ENUM ('RESTAURANT', 'ROOM_DELIVERY');

-- CreateEnum
CREATE TYPE "BreakfastOrderStatus" AS ENUM ('SUBMITTED', 'CONFIRMED', 'PREPARING', 'SERVED', 'CANCELLED', 'NO_SHOW');

-- CreateTable
CREATE TABLE "hotel_breakfast_configs" (
    "hotelId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "serviceStartTime" VARCHAR(8) NOT NULL DEFAULT '06:30',
    "serviceEndTime" VARCHAR(8) NOT NULL DEFAULT '09:30',
    "timeSlotsJson" JSONB NOT NULL DEFAULT '["06:30-07:30","07:30-08:30","08:30-09:30"]',
    "cutoffMode" "BreakfastCutoffMode" NOT NULL DEFAULT 'PREVIOUS_DAY',
    "cutoffTime" VARCHAR(8) NOT NULL DEFAULT '21:00',
    "allowRestaurantDineIn" BOOLEAN NOT NULL DEFAULT true,
    "allowRoomDelivery" BOOLEAN NOT NULL DEFAULT false,
    "defaultNotice" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hotel_breakfast_configs_pkey" PRIMARY KEY ("hotelId")
);

-- CreateTable
CREATE TABLE "hotel_breakfast_menu_items" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "categoryType" "BreakfastMenuCategoryType" NOT NULL DEFAULT 'MAIN',
    "name" VARCHAR(160) NOT NULL,
    "description" VARCHAR(600),
    "imageUrl" VARCHAR(500),
    "price" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'VND',
    "dietaryTags" JSONB,
    "maxQuantityPerOrder" INTEGER NOT NULL DEFAULT 10,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isAvailableToday" BOOLEAN NOT NULL DEFAULT true,
    "status" "ServiceCatalogStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hotel_breakfast_menu_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hotel_breakfast_menu_item_translations" (
    "id" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "locale" VARCHAR(10) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "description" VARCHAR(600),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hotel_breakfast_menu_item_translations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guest_breakfast_orders" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "stayId" TEXT NOT NULL,
    "sessionId" TEXT,
    "serviceDate" VARCHAR(10) NOT NULL,
    "servingSlot" VARCHAR(32) NOT NULL,
    "deliveryMode" "BreakfastDeliveryMode" NOT NULL DEFAULT 'RESTAURANT',
    "guestCountSnapshot" INTEGER NOT NULL DEFAULT 1,
    "guestNote" VARCHAR(500),
    "staffNote" VARCHAR(500),
    "status" "BreakfastOrderStatus" NOT NULL DEFAULT 'SUBMITTED',
    "totalAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'VND',
    "billingPostStatus" "GuestRequestBillingPostStatus" NOT NULL DEFAULT 'NONE',
    "billingPostedAt" TIMESTAMP(3),
    "billingFolioItemId" TEXT,
    "source" VARCHAR(24) NOT NULL DEFAULT 'GUEST_QR',
    "createdByUserId" TEXT,
    "updatedByUserId" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "preparingAt" TIMESTAMP(3),
    "servedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guest_breakfast_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guest_breakfast_order_items" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "menuItemId" TEXT,
    "itemNameSnapshot" VARCHAR(160) NOT NULL,
    "categoryTypeSnapshot" "BreakfastMenuCategoryType" NOT NULL,
    "unitPriceSnapshot" DECIMAL(12,2) NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "lineTotalSnapshot" DECIMAL(12,2) NOT NULL,
    "itemNote" VARCHAR(300),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guest_breakfast_order_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "hotel_breakfast_menu_items_hotelId_status_categoryType_sort_idx" ON "hotel_breakfast_menu_items"("hotelId", "status", "categoryType", "sortOrder");

-- CreateIndex
CREATE INDEX "hotel_breakfast_menu_items_hotelId_status_isAvailableToday__idx" ON "hotel_breakfast_menu_items"("hotelId", "status", "isAvailableToday", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_breakfast_menu_item_translations_menuItemId_locale_key" ON "hotel_breakfast_menu_item_translations"("menuItemId", "locale");

-- CreateIndex
CREATE INDEX "hotel_breakfast_menu_item_translations_locale_idx" ON "hotel_breakfast_menu_item_translations"("locale");

-- CreateIndex
CREATE UNIQUE INDEX "guest_breakfast_orders_billingFolioItemId_key" ON "guest_breakfast_orders"("billingFolioItemId");

-- CreateIndex
CREATE UNIQUE INDEX "guest_breakfast_orders_stayId_serviceDate_key" ON "guest_breakfast_orders"("stayId", "serviceDate");

-- CreateIndex
CREATE INDEX "guest_breakfast_orders_hotelId_serviceDate_status_idx" ON "guest_breakfast_orders"("hotelId", "serviceDate", "status");

-- CreateIndex
CREATE INDEX "guest_breakfast_orders_roomId_serviceDate_idx" ON "guest_breakfast_orders"("roomId", "serviceDate");

-- CreateIndex
CREATE INDEX "guest_breakfast_orders_hotelId_stayId_idx" ON "guest_breakfast_orders"("hotelId", "stayId");

-- CreateIndex
CREATE INDEX "guest_breakfast_order_items_orderId_idx" ON "guest_breakfast_order_items"("orderId");

-- CreateIndex
CREATE INDEX "guest_breakfast_order_items_menuItemId_idx" ON "guest_breakfast_order_items"("menuItemId");

-- AddForeignKey
ALTER TABLE "hotel_breakfast_configs" ADD CONSTRAINT "hotel_breakfast_configs_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_breakfast_menu_items" ADD CONSTRAINT "hotel_breakfast_menu_items_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_breakfast_menu_item_translations" ADD CONSTRAINT "hotel_breakfast_menu_item_translations_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "hotel_breakfast_menu_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_breakfast_orders" ADD CONSTRAINT "guest_breakfast_orders_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_breakfast_orders" ADD CONSTRAINT "guest_breakfast_orders_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_breakfast_orders" ADD CONSTRAINT "guest_breakfast_orders_stayId_fkey" FOREIGN KEY ("stayId") REFERENCES "GuestStay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_breakfast_orders" ADD CONSTRAINT "guest_breakfast_orders_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "GuestSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_breakfast_orders" ADD CONSTRAINT "guest_breakfast_orders_billingFolioItemId_fkey" FOREIGN KEY ("billingFolioItemId") REFERENCES "FolioItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_breakfast_order_items" ADD CONSTRAINT "guest_breakfast_order_items_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "guest_breakfast_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_breakfast_order_items" ADD CONSTRAINT "guest_breakfast_order_items_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "hotel_breakfast_menu_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;
