
# Tomato Live - Order Placement Test
# Make sure the API server is running before executing this script.

$baseUrl = "http://localhost:3000"

Write-Host "Creating test actors..." -ForegroundColor Cyan

$actorBody = @{
    customers = 1
    restaurants = 1
    riders = 2
    near = @{
        lat = 17.3850
        lng = 78.4867
    }
    rider_capacity = 2
} | ConvertTo-Json -Depth 5

$actors = Invoke-RestMethod `
    -Uri "$baseUrl/api/eval/actors" `
    -Method POST `
    -ContentType "application/json" `
    -Body $actorBody

$customer = $actors.customers[0]
$restaurant = $actors.restaurants[0]

Write-Host "Test actors created." -ForegroundColor Green

Write-Host "Placing test order..." -ForegroundColor Cyan

$orderBody = @{
    restaurant_id = $restaurant.id
    delivery = @{
        lat = 17.3850
        lng = 78.4867
    }
    items = @(
        @{
            name = "Tomato"
            qty = 2
            price = 30
        },
        @{
            name = "Potato"
            qty = 1
            price = 40
        }
    )
} | ConvertTo-Json -Depth 5

$order = Invoke-RestMethod `
    -Uri "$baseUrl/api/orders" `
    -Method POST `
    -Headers @{
        Authorization = "Bearer $($customer.token)"
        "Idempotency-Key" = "tomato-test-$([guid]::NewGuid())"
    } `
    -ContentType "application/json" `
    -Body $orderBody

Write-Host "`nORDER CREATED SUCCESSFULLY" -ForegroundColor Green
$order | ConvertTo-Json -Depth 10
