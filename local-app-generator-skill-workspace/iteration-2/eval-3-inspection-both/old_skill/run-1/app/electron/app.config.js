window.APP_CONFIG = {
  "title": "设备巡检记录",
  "menuGroups": [
    {
      "key": "inspection",
      "name": "巡检管理",
      "icon": "calendar",
      "sort": 10
    }
  ],
  "objects": [
    {
      "object_key": "inspection_record",
      "object_name": "巡检记录",
      "description": "记录设备巡检情况和发现的问题",
      "fields": [
        {
          "field_key": "device_code",
          "label": "设备编号",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "device_name",
          "label": "设备名称",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "inspect_date",
          "label": "巡检日期",
          "type": "date",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "inspector",
          "label": "巡检人",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "result",
          "label": "巡检结果",
          "type": "select",
          "required": true,
          "show_table": true,
          "width": null,
          "options": [
            "正常",
            "异常",
            "维修中"
          ]
        },
        {
          "field_key": "problem_desc",
          "label": "问题描述",
          "type": "textarea",
          "required": false,
          "show_table": false,
          "width": null
        }
      ],
      "menu": {
        "group": "inspection",
        "name": "巡检记录",
        "icon": "list",
        "sort": 10
      },
      "sampleData": [
        {
          "device_code": "EQ-001",
          "device_name": "1号空压机",
          "inspect_date": "2026-12-01",
          "inspector": "张三",
          "result": "正常",
          "problem_desc": ""
        },
        {
          "device_code": "EQ-002",
          "device_name": "2号冷却泵",
          "inspect_date": "2026-12-02",
          "inspector": "李四",
          "result": "异常",
          "problem_desc": "运行时有异响，轴承温度偏高"
        },
        {
          "device_code": "EQ-003",
          "device_name": "配电柜A",
          "inspect_date": "2026-12-03",
          "inspector": "王五",
          "result": "维修中",
          "problem_desc": "断路器跳闸，已报修"
        }
      ]
    }
  ]
};
