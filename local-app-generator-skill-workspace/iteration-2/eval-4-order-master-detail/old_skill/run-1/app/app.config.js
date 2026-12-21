window.APP_CONFIG = {
  "title": "订单管理系统",
  "menuGroups": [
    {
      "key": "order_mgmt",
      "name": "订单管理",
      "icon": "cart",
      "sort": 10
    }
  ],
  "objects": [
    {
      "object_key": "product",
      "object_name": "产品档案",
      "description": "管理产品名称、编码、单价和库存",
      "fields": [
        {
          "field_key": "name",
          "label": "产品名称",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "code",
          "label": "产品编码",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "price",
          "label": "单价",
          "type": "number",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "stock",
          "label": "库存",
          "type": "number",
          "required": false,
          "show_table": true,
          "width": null
        }
      ],
      "menu": {
        "group": "order_mgmt",
        "name": "产品档案",
        "icon": "box",
        "sort": 10
      },
      "sampleData": [
        {
          "name": "手机",
          "code": "P001",
          "price": 5000,
          "stock": 100
        },
        {
          "name": "蓝牙耳机",
          "code": "P002",
          "price": 200,
          "stock": 300
        },
        {
          "name": "充电器",
          "code": "P003",
          "price": 99,
          "stock": 500
        }
      ]
    },
    {
      "object_key": "sales_order",
      "object_name": "销售订单",
      "description": "订单主信息；明细在新增/编辑弹窗中维护，点“查看”进入详情页查看明细",
      "fields": [
        {
          "field_key": "order_no",
          "label": "订单号",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "customer",
          "label": "客户",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "order_date",
          "label": "下单日期",
          "type": "date",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "total_amount",
          "label": "订单总金额",
          "type": "number",
          "required": false,
          "show_table": true,
          "width": null
        }
      ],
      "menu": {
        "group": "order_mgmt",
        "name": "销售订单",
        "icon": "file-text",
        "sort": 20
      },
      "sampleData": [
        {
          "order_no": "ORD001",
          "customer": "张三",
          "order_date": "2024-01-15",
          "total_amount": 5400,
          "items": [
            {
              "product_code": "P001",
              "product_name": "手机",
              "quantity": 1,
              "price": 5000,
              "subtotal": 5000
            },
            {
              "product_code": "P002",
              "product_name": "蓝牙耳机",
              "quantity": 2,
              "price": 200,
              "subtotal": 400
            }
          ]
        }
      ]
    }
  ]
};
