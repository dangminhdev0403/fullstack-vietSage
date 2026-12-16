-- Run in the project and location of the linked full Vietnam Places Insights listing.
-- The country dataset defines coverage. The snapshot must already exist.
SELECT WITH AGGREGATION_THRESHOLD
  snapshot_date AS snapshot_month,
  COALESCE(administrative_area_level_1_name, 'Chưa xác định') AS province_or_city,
  COUNT(*) AS future_opening_lodging_count
FROM `places_insights___vn.places_historical`
WHERE snapshot_date = DATE '2026-12-01'
  AND business_status = 'FUTURE_OPENING'
  AND (
    'lodging' IN UNNEST(types)
    OR 'hotel' IN UNNEST(types)
    OR 'resort_hotel' IN UNNEST(types)
  )
GROUP BY snapshot_month, province_or_city
ORDER BY future_opening_lodging_count DESC, province_or_city;
