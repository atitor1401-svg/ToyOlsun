// The service columns the app reads. telegram_chat_id is deliberately absent:
// only the server (submit-order) uses it.
export const SERVICE_COLUMNS =
    'id,created_at,title,price,unit,rating,img,category,tags,event_type,address,phone,description,capacity,images,owner_id,status,promo_active';
