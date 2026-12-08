package com.chatapp;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(properties = {
		"app.supabase-url=http://127.0.0.1:1",
		"spring.datasource.url=jdbc:postgresql://127.0.0.1:1/none",
		"spring.datasource.username=nobody",
		"spring.datasource.password=nothing"})
class ServerApplicationTests {

	@Test
	void contextLoads() {
	}

}
