package interleaf

import (
	"encoding/json"
	"strings"
	"testing"
)

// 两项阅读定制都要能持久化，并在启动时读取的 /api/settings 响应里原样返回。
func TestReadingTweaksPersistBothModes(t *testing.T) {
	s := testServer(t)
	s.Token = "test-secret"
	cases := []map[string]string{
		{"doubleClickSelection": "sentence", "blockClickAction": "focus"},
		{"doubleClickSelection": "word", "blockClickAction": "none"},
	}
	for _, want := range cases {
		body, _ := json.Marshal(want)
		if w := request(t, s, "PUT", "/api/settings", strings.NewReader(string(body))); w.Code != 200 {
			t.Fatal(w.Body.String())
		}
		var stored string
		if err := s.Store.DB.QueryRow("SELECT value FROM settings WHERE key='interleaf'").Scan(&stored); err != nil {
			t.Fatal(err)
		}
		response := request(t, s, "GET", "/api/settings", nil)
		for _, data := range []string{stored, response.Body.String()} {
			var saved map[string]any
			if err := json.Unmarshal([]byte(data), &saved); err != nil {
				t.Fatalf("settings not readable: %s", data)
			}
			for key, value := range want {
				if saved[key] != value {
					t.Fatalf("%s not retained as %q: %s", key, value, data)
				}
			}
		}
	}
}

func TestReadingTweaksRejectUnknownValues(t *testing.T) {
	s := testServer(t)
	s.Token = "test-secret"
	bodies := []string{
		`{"doubleClickSelection":"paragraph"}`,
		`{"doubleClickSelection":""}`,
		`{"doubleClickSelection":1}`,
		`{"blockClickAction":"zoom"}`,
		`{"blockClickAction":false}`,
	}
	for _, body := range bodies {
		if w := request(t, s, "PUT", "/api/settings", strings.NewReader(body)); w.Code != 400 {
			t.Fatalf("%s accepted: %d", body, w.Code)
		}
	}
}
