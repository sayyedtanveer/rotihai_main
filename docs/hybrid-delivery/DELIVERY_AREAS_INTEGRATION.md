# Delivery Areas integration

Open **Admin → Delivery Areas** to maintain the current area records, pincode lists, coordinates and active state. The **Delivery Area Coverage** panel under Global Delivery Pricing reads those records. Its labels show the effective pricing scope and whether an active legacy rate exists for an area's pincodes. A linked area's pincode count reflects valid, distinct six-digit entries.

| Area state | Global pricing outcome |
| --- | --- |
| Active with the requested six-digit pincode | The address can proceed to vendor and slab checks. |
| Active with no valid pincodes | Admin sees a coverage warning. The area provides no eligible pincodes. |
| Inactive | Its mapping cannot grant service. |
| Multiple active areas contain the pincode | The pincode is covered and the same global fee schedule applies. Preview validates the specifically selected area. |
| New active area with a valid pincode | Eligible kitchen/address pairs inherit the existing global schedule immediately after the area is saved. |

Vendor pickup and customer destination coordinates determine distance. Area centres assist location selection. The server rounds straight-line Haversine distance to 0.01 km and checks the kitchen's radius. It applies the configured road multiplier when enabled, then rounds chargeable distance to 0.01 km for slab selection. A configured pincode can still be outside a kitchen's radius or have no matching fee slab.

The named Mumbai areas in the fixture are synthetic. The business operator can determine real coverage with the read-only area inventory in [Manual SQL](GLOBAL_DELIVERY_PRICING_MANUAL_SQL.md) on a separately approved target.
